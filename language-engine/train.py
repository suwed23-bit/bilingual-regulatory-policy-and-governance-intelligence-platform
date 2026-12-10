"""Bounded, offline bidirectional LoRA pilot and synthetic CPU smoke."""
import argparse
from dataclasses import asdict, dataclass, fields
import importlib.metadata
import platform
import math
import os
from pathlib import Path
import random
import re
import resource
import sys
import tempfile
import time

from corpus import canonical, digest, file_sha, jsonl, normalized, registry, strict_json, text
from evaluate import load_cases

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
SHA = re.compile(r"[0-9a-f]{64}")
FILES = ("adapter_config.json", "adapter_model.safetensors", "optimizer.safetensors")
TARGETS = ("q", "v")
# Formal snapshots created by the last pipeline before personal experiments.
PRE_PERSONAL_PIPELINE_SHA = "36267e9bf7e41420c3728f5b6a2e93f585d9997e7b618b7b97328a262916bd07"
SMOKE = (
    {"en": "Line 14.", "dv": "ލައިން 14."},
    {"en": "Page 2.", "dv": "ޞަފްޙާ 2."},
    {"en": "This is a test.", "dv": "މިއީ ޓެސްޓެއް."},
)


@dataclass(frozen=True)
class Config:
    version: int
    seed: int
    max_steps: int
    max_seconds: int
    max_train_pairs: int
    max_input_tokens: int
    max_target_tokens: int
    accumulation: int
    eval_every: int
    patience: int
    learning_rate: float
    lora_rank: int
    lora_alpha: int
    lora_dropout: float

    def validate(self):
        bounds = {
            "version": (1, 1), "seed": (0, 2**31 - 201), "max_steps": (1, 200),
            "max_seconds": (1, 7200), "max_train_pairs": (1, 1000),
            "max_input_tokens": (8, 256), "max_target_tokens": (8, 256),
            "accumulation": (1, 8), "eval_every": (1, 25), "patience": (1, 5),
            "lora_rank": (1, 16), "lora_alpha": (1, 32),
        }
        for name, (low, high) in bounds.items():
            value = getattr(self, name)
            if type(value) is not int or not low <= value <= high:
                raise ValueError(f"Configuration out of bounds: {name}")
        for name, low, high in (("learning_rate", 1e-6, 1e-3), ("lora_dropout", 0, 0.2)):
            value = getattr(self, name)
            if type(value) not in (int, float) or not low <= value <= high:
                raise ValueError(f"Configuration out of bounds: {name}")
        return self


def load_config(path):
    data = strict_json(path.read_text(encoding="utf-8"))
    if not isinstance(data, dict) or set(data) != {field.name for field in fields(Config)}:
        raise ValueError("Invalid training configuration keys")
    return Config(**data).validate()


def private_path(path):
    if path.resolve().is_relative_to(ROOT):
        raise ValueError("Keep checkpoints, run approvals and corpus outside the repository")
    return path.resolve()


def verified_file(path, expected):
    if not isinstance(expected, str) or not SHA.fullmatch(expected) or path.is_symlink() or file_sha(path) != expected:
        raise ValueError(f"Artifact hash mismatch: {path.name}")


def preflight(directory, registry_path, config, personal=False):
    directory = private_path(directory)
    sources = registry(registry_path)
    manifest_path = directory / "manifest.json"
    manifest = strict_json(manifest_path.read_text(encoding="utf-8"))
    if manifest.get("mode") != ("personal-experiment" if personal else None) or manifest.get("researchEvaluation") is not False:
        raise ValueError("Corpus does not match the requested training lane")
    if personal and (set(manifest.get("splits", {})) != {"train", "validation"}
                     or set(manifest.get("artifacts", {})) != {"train.jsonl", "validation.jsonl", "quarantine.jsonl"}):
        raise ValueError("Personal experiments cannot contain formal references")
    verified_file(registry_path, manifest.get("registrySha256"))
    if personal or manifest.get("pipelineSha256") != PRE_PERSONAL_PIPELINE_SHA:
        verified_file(HERE / "corpus.py", manifest.get("pipelineSha256"))
    splits = {}
    seen = {key: {} for key in ("pair_id", "document_id", "split_group", "en", "dv")}
    for split in (("train", "validation") if personal else ("train", "validation", "test")):
        filename = split + ".jsonl"
        path = directory / filename
        verified_file(path, manifest["artifacts"].get(filename))
        if path.stat().st_size > 8 * 1024 * 1024:
            raise ValueError("Pilot split exceeds byte budget")
        rows = []
        for _, row in jsonl(path):
            if (not row or row.get("split") != split or
                not all(text(row.get(key)) for key in (*seen, "source_id", "version", "rights_evidence"))):
                raise ValueError("Invalid exported pair")
            source = sources.get(row["source_id"])
            purpose = "evaluation" if split == "test" or (personal and split == "validation") else "training"
            if (
                not source or source["status"] != "approved"
                or not source["permissions"][purpose]
                or (personal and not source["permissions"]["training"])
                or (not personal and not source["permissions"]["commercial"])
                or row["rights_evidence"] != source["evidence"]
                or row["version"] not in source["document_versions"].get(row["document_id"], [])
            ):
                raise ValueError("Pair rights are missing, stale or ineligible")
            expected_quality = "owner-checked" if personal else "human-reference" if split == "test" else "human-reviewed"
            if row.get("quality") != expected_quality or (split == "test" and not text(row.get("reviewer"))):
                raise ValueError("Pair review is missing or ineligible")
            for key, index in seen.items():
                value = normalized(row[key]).casefold() if key in ("en", "dv") else row[key]
                previous = index.get(value)
                if previous is not None and (previous != split or key in ("pair_id", "en", "dv")):
                    raise ValueError("Duplicate pair or cross-split document leakage")
                index[value] = split
            rows.append(row)
            if len(rows) > config.max_train_pairs:
                raise ValueError("Split exceeds the configured pilot pair cap")
        if not rows or len(rows) != manifest["splits"].get(split):
            raise ValueError("Empty split or split count mismatch")
        splits[split] = rows
    if len(splits["train"]) + len(splits["validation"]) > config.max_train_pairs:
        raise ValueError("Total training and validation pairs exceed the pilot cap")
    if personal:
        return splits, file_sha(manifest_path)
    benchmark = directory / "benchmark.json"
    verified_file(benchmark, manifest["artifacts"].get(benchmark.name))
    test_pairs = {row["pair_id"]: row for row in splits["test"]}
    cases = load_cases(benchmark)
    if len(cases) != len(test_pairs) * 2:
        raise ValueError("Benchmark does not cover both directions of the frozen test split")
    for case in cases:
        pair_id, _, target = case["id"].rpartition(":")
        source = "en" if target == "dv" else "dv"
        row = test_pairs.get(pair_id)
        if not row or target != case["target"] or any(
            case.get(field) != value for field, value in {
                "text": row[source], "reference": row[target], "domain": row["domain"],
                "reviewer": row["reviewer"], "split_group": row["split_group"], "source_id": row["source_id"],
            }.items()
        ):
            raise ValueError("Benchmark does not match the reviewed test split")
    return splits, file_sha(manifest_path)


def verify_base(path, approval):
    path = private_path(path)
    expected = approval.get("base_files")
    required = {"config.json", "model.safetensors", "tokenizer_config.json"}
    allowed = required | {"spiece.model", "special_tokens_map.json", "generation_config.json", "tokenizer.json"}
    if not isinstance(expected, dict) or not required <= expected.keys() or not expected.keys() <= allowed:
        raise ValueError("Require a pinned, single-file SafeTensors base and tokenizer")
    if set(expected) != {item.name for item in path.iterdir()}:
        raise ValueError("Use a dedicated directory with only approved base assets")
    for name, expected_hash in expected.items():
        verified_file(path / name, expected_hash)
    base = strict_json((path / "config.json").read_text(encoding="utf-8"))
    if base.get("model_type") not in ("mt5", "t5"):
        raise ValueError("Unsupported model family for q/v LoRA")
    if (path / "model.safetensors").stat().st_size > 1_500_000_000:
        raise ValueError("Base exceeds the 1.5 GB pilot weight cap")
    return path


def read_approval(path, manifest_sha, config_sha, personal=False):
    approval = strict_json(private_path(path).read_text(encoding="utf-8"))
    required = ("owner_approval", "rights_review", "base_model", "base_revision", "base_license", "base_license_evidence")
    if (
        not isinstance(approval, dict) or approval.get("scope") != ("ple-personal-experiment" if personal else "ple-0.2-real-training")
        or not all(text(approval.get(key)) for key in required)
        or approval.get("corpus_manifest_sha256") != manifest_sha or approval.get("config_sha256") != config_sha
        or approval.get("compute_ceiling_usd") != 0
    ):
        raise ValueError("An owner-approved run record must bind the corpus, configuration, base provenance and zero budget")
    return approval


def encode_pairs(pairs, tokenizer, config):
    encoded = []
    for pair in pairs:
        directions = []
        for target, source in (("en", "dv"), ("dv", "en")):
            source_text = pair.get("normalized", pair)[source]
            target_text = pair.get("normalized", pair)[target]
            prompt = f"translate {source} to {target}: {source_text}"
            inputs = tokenizer.encode(prompt, add_special_tokens=True)
            labels = tokenizer.encode(target_text, add_special_tokens=True)
            if not inputs or not labels or len(inputs) > config.max_input_tokens or len(labels) > config.max_target_tokens:
                raise ValueError("Oversize or empty segment; correct corpus before training")
            directions.append((inputs, labels))
        encoded.append(directions)
    return encoded


def pad_batch(examples, pad_id):
    source_width = max(len(inputs) for inputs, _ in examples)
    target_width = max(len(labels) for _, labels in examples)
    return {
        "input_ids": [inputs + [pad_id] * (source_width - len(inputs)) for inputs, _ in examples],
        "attention_mask": [[1] * len(inputs) + [0] * (source_width - len(inputs)) for inputs, _ in examples],
        "labels": [labels + [-100] * (target_width - len(labels)) for _, labels in examples],
    }


def pair_at(length, offset, seed):
    epoch, index = divmod(offset, length)
    order = list(range(length))
    random.Random(seed + epoch).shuffle(order)
    return order[index]


def save_checkpoint(output, model, optimizer, state):
    from safetensors.torch import save_file

    step = state["step"]
    destination = output / f"step-{step:04d}"
    if destination.exists():
        raise ValueError("Checkpoint already exists; resume latest or select a new output")
    with tempfile.TemporaryDirectory(prefix=".checkpoint-", dir=output) as temporary:
        staging = Path(temporary) / "payload"
        model.save_pretrained(staging, safe_serialization=True)
        (staging / "README.md").unlink(missing_ok=True)
        optimizer_state = optimizer.state_dict()
        tensors = {f"{parameter}.{key}": value.detach().cpu().contiguous()
                   for parameter, values in optimizer_state["state"].items() for key, value in values.items()}
        save_file(tensors, staging / "optimizer.safetensors")
        state = {**state, "optimizer_groups": optimizer_state["param_groups"],
                 "files": {name: file_sha(staging / name) for name in FILES}}
        (staging / "run.json").write_text(canonical(state) + "\n", encoding="utf-8")
        staging.rename(destination)
    return destination


def restore_checkpoint(checkpoint, model, optimizer, identity):
    from peft import get_peft_model_state_dict, set_peft_model_state_dict
    from safetensors.torch import load_file

    state = strict_json((checkpoint / "run.json").read_text(encoding="utf-8"))
    if state.get("identity") != identity:
        raise ValueError("Resume identity differs from the checkpoint")
    if type(state.get("step")) is not int or not 1 <= state["step"] <= identity["config"]["max_steps"]:
        raise ValueError("Invalid checkpoint step")
    for name in FILES:
        verified_file(checkpoint / name, state["files"].get(name))
    adapter = load_file(checkpoint / "adapter_model.safetensors")
    expected = get_peft_model_state_dict(model)
    if adapter.keys() != expected.keys() or any(adapter[key].shape != expected[key].shape for key in expected):
        raise ValueError("Adapter tensors do not match this model")
    set_peft_model_state_dict(model, adapter)
    optimizer_values = {}
    for name, value in load_file(checkpoint / "optimizer.safetensors").items():
        parameter, _, key = name.partition(".")
        if key not in ("step", "exp_avg", "exp_avg_sq"):
            raise ValueError("Unexpected optimizer tensor")
        optimizer_values.setdefault(int(parameter), {})[key] = value
    expected_groups = optimizer.state_dict()["param_groups"]
    if canonical(expected_groups) != canonical(state["optimizer_groups"]) or set(optimizer_values) != {
        parameter for group in expected_groups for parameter in group["params"]
    }:
        raise ValueError("Checkpoint optimizer groups do not match")
    optimizer.load_state_dict({"state": optimizer_values, "param_groups": expected_groups})
    return state


def train(args):
    start = time.monotonic()
    import torch
    from peft import LoraConfig, TaskType, get_peft_model
    from transformers import AutoTokenizer, ByT5Tokenizer, MT5ForConditionalGeneration, T5Config, T5ForConditionalGeneration

    output = private_path(args.output)
    if args.command == "smoke":
        config = Config(1, 20261207, 2, 120, 3, 96, 64, 1, 1, 2, 0.0002, 2, 4, 0.05).validate()
        pairs = {"train": SMOKE[:2], "validation": SMOKE[2:]}
        device = "cpu"
        model_identity = {"model": "tiny-random-t5", "corpus_sha256": digest(canonical(SMOKE))}
    else:
        config = load_config(args.config)
        personal = args.command == "experiment"
        pairs, manifest_sha = preflight(args.corpus, args.registry, config, personal=personal)
        approval = read_approval(args.approval, manifest_sha, file_sha(args.config), personal=personal)
        base = verify_base(args.base, approval)
        if not torch.cuda.is_available() or torch.cuda.get_device_properties(0).total_memory < 14 * 1024**3:
            raise ValueError("Real pilot requires an approved GPU with at least 14 GiB device memory")
        device = "cuda"
        available = torch.cuda.get_device_properties(0).total_memory
        torch.cuda.set_per_process_memory_fraction(min(0.9, 12 * 1024**3 / available), 0)
        model_identity = {"model": approval["base_model"], "revision": approval["base_revision"],
                          "license": approval["base_license"], "base_files": approval["base_files"],
                          "corpus_sha256": manifest_sha, "approval_sha256": file_sha(args.approval)}
    torch.set_num_threads(2)
    torch.use_deterministic_algorithms(True)
    torch.manual_seed(config.seed)
    if args.command == "smoke":
        tokenizer = ByT5Tokenizer()
        model = T5ForConditionalGeneration(T5Config(
            vocab_size=len(tokenizer), d_model=16, d_ff=32, d_kv=8, num_heads=2,
            num_layers=1, num_decoder_layers=1, decoder_start_token_id=0, pad_token_id=0, eos_token_id=1,
        ))
    else:
        tokenizer = AutoTokenizer.from_pretrained(base, local_files_only=True, trust_remote_code=False)
        model_type = strict_json((base / "config.json").read_text(encoding="utf-8"))["model_type"]
        model_class = MT5ForConditionalGeneration if model_type == "mt5" else T5ForConditionalGeneration
        model = model_class.from_pretrained(base, local_files_only=True, use_safetensors=True)

    targets = [name for name, layer in model.named_modules()
               if name.rsplit(".", 1)[-1] in TARGETS and isinstance(layer, torch.nn.Linear)]
    if not all(any(name.endswith("." + target) for name in targets) for target in TARGETS):
        raise ValueError("Expected q and v attention projections")
    model = get_peft_model(model, LoraConfig(
        task_type=TaskType.SEQ_2_SEQ_LM, target_modules=list(TARGETS), r=config.lora_rank,
        lora_alpha=config.lora_alpha, lora_dropout=config.lora_dropout, bias="none",
    )).to(device)
    parameters = [param for param in model.parameters() if param.requires_grad]
    if not parameters or any("lora_" not in name for name, param in model.named_parameters() if param.requires_grad):
        raise ValueError("Unexpected trainable parameters")
    optimizer = torch.optim.AdamW(parameters, lr=config.learning_rate)
    training = encode_pairs(pairs["train"], tokenizer, config)
    validation = encode_pairs(pairs["validation"], tokenizer, config)
    mode = {"smoke": "synthetic-smoke", "pilot": "real-data-pilot", "experiment": "personal-experiment"}[args.command]
    identity = {
        **model_identity, "config": asdict(config), "code_sha256": file_sha(Path(__file__)),
        "lock_sha256": file_sha(HERE / "requirements.lock"), "device": device,
        "python": platform.python_version(), "torch": str(torch.__version__),
        "packages": {name: importlib.metadata.version(name) for name in ("accelerate", "peft", "safetensors", "transformers")},
    }
    if args.command == "experiment":
        identity["mode"] = mode
    completed_step, best_loss, stale, best_step, consumed_seconds = 0, math.inf, 0, 0, 0.0
    if args.resume:
        checkpoint = private_path(args.resume)
        if checkpoint.parent != output:
            raise ValueError("Resume checkpoint must be a direct child of the output directory")
        state = restore_checkpoint(checkpoint, model, optimizer, identity)
        completed_step, best_loss, stale = state["step"], state["best_validation_loss"], state["stale_evaluations"]
        best_step, consumed_seconds = state["best_step"], state["consumed_seconds"]
        if not 1 <= best_step <= completed_step or not 0 <= consumed_seconds < config.max_seconds:
            raise ValueError("Invalid best step or exhausted checkpoint time budget")
        last = checkpoint
    else:
        output.mkdir(mode=0o700, parents=True, exist_ok=False)
        last = None
    limit = min(args.stop_after or config.max_steps, config.max_steps)
    if stale >= config.patience:
        raise ValueError("Checkpoint has already reached the early-stopping limit")
    if not completed_step < limit:
        raise ValueError("Selected step limit must exceed the checkpoint step")

    def compute_loss(examples):
        if consumed_seconds + time.monotonic() - start >= config.max_seconds:
            raise TimeoutError("Training wall-time budget reached")
        padded = pad_batch(examples, tokenizer.pad_token_id)
        return model(**{key: torch.tensor(value, device=device) for key, value in padded.items()}).loss

    for step in range(completed_step + 1, limit + 1):
        model.train()
        torch.manual_seed(config.seed + step)
        optimizer.zero_grad(set_to_none=True)
        running = 0.0
        for turn in range(config.accumulation):
            offset = (step - 1) * config.accumulation + turn
            pair = training[pair_at(len(training), offset, config.seed)]
            loss = compute_loss(pair)
            if not torch.isfinite(loss):
                raise ValueError("Nonfinite training loss")
            running += float(loss.detach())
            (loss / config.accumulation).backward()
        torch.nn.utils.clip_grad_norm_(parameters, 1.0, error_if_nonfinite=True)
        optimizer.step()
        if step % config.eval_every and step != limit:
            continue
        model.eval()
        with torch.no_grad():
            validation_loss = sum(float(compute_loss(pair)) for pair in validation) / len(validation)
        if not math.isfinite(validation_loss):
            raise ValueError("Nonfinite validation loss")
        if validation_loss < best_loss:
            best_loss, stale, best_step = validation_loss, 0, step
        else:
            stale += 1
        state = {"identity": identity, "step": step, "best_validation_loss": best_loss,
                 "best_step": best_step, "consumed_seconds": consumed_seconds + time.monotonic() - start,
                 "stale_evaluations": stale, "validation_loss": validation_loss,
                 "training_loss": running / config.accumulation,
                 "mode": mode}
        last = save_checkpoint(output, model, optimizer, state)
        print(canonical({k: state[k] for k in ("mode", "step", "training_loss", "validation_loss")}), flush=True)
        if stale >= config.patience:
            break
    assert last is not None
    report = {
        "mode": state["mode"], "promotion": "disabled", "checkpoint": last.name, "best_checkpoint": f"step-{best_step:04d}",
        "adapter_sha256": file_sha(last / "adapter_model.safetensors"),
        "run_sha256": file_sha(last / "run.json"), "steps": step,
        "train_pairs": len(training), "validation_pairs": len(validation),
        "trainable_parameters": sum(value.numel() for value in parameters),
        "seconds": time.monotonic() - start, "total_active_seconds": consumed_seconds + time.monotonic() - start, "peak_rss_kib": resource.getrusage(resource.RUSAGE_SELF).ru_maxrss,
        "peak_gpu_bytes": torch.cuda.max_memory_allocated() if device == "cuda" else 0,
    }
    (output / "report.json").write_text(canonical(report) + "\n", encoding="utf-8")
    print(canonical(report))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    smoke = commands.add_parser("smoke")
    pilot = commands.add_parser("pilot")
    experiment = commands.add_parser("experiment")
    for command in (smoke, pilot, experiment):
        command.add_argument("--output", type=Path, required=True)
        command.add_argument("--resume", type=Path)
        command.add_argument("--stop-after", type=int, choices=range(1, 201), metavar="1..200")
    for command in (pilot, experiment):
        for option in ("config", "corpus", "registry", "base", "approval"):
            command.add_argument(f"--{option}", type=Path, required=True)
    args = parser.parse_args()
    os.environ.update(HF_HUB_OFFLINE="1", TRANSFORMERS_OFFLINE="1", CUBLAS_WORKSPACE_CONFIG=":4096:8")
    try:
        train(args)
    except (OSError, ValueError, TimeoutError, KeyError, TypeError, RuntimeError, ImportError) as error:
        # Library errors may include paths or raw input. Log only the error class.
        detail = str(error) if type(error) in (ValueError, TimeoutError) else type(error).__name__
        print(f"PLE training stopped: {detail}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
