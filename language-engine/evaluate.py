"""Verify and run the local baseline, or measure offline tokenizer coverage."""
import argparse
from collections import Counter, defaultdict
import json
import os
from pathlib import Path
import platform
import re
import resource
import statistics
import subprocess
import sys
import tempfile
import time

from corpus import canonical, file_sha, normalized, strict_json, text, LATIN, THAANA


HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
MODELS = HERE / "manifests" / "models.json"


def baseline_manifest():
    return strict_json(MODELS.read_text(encoding="utf-8"))["models"][0]


def check_checkpoint(path):
    model = baseline_manifest()
    for name, expected in model["files"].items():
        if file_sha(path / name) != expected:
            raise ValueError(f"Unexpected baseline asset hash: {name}")
    if set(model["files"]) != {item.name for item in path.iterdir()}:
        raise ValueError("Use a dedicated baseline folder containing only the pinned assets")
    return model


def load_cases(path):
    if path.stat().st_size > 4 * 1024 * 1024:
        raise ValueError("Benchmark exceeds 4 MiB")
    cases = strict_json(path.read_text(encoding="utf-8"))
    if not isinstance(cases, list) or not 1 <= len(cases) <= 1_000:
        raise ValueError("Expected between 1 and 1,000 benchmark cases")
    ids = set()
    for case in cases:
        if not isinstance(case, dict) or not text(case.get("id")) or case["id"] in ids:
            raise ValueError("Invalid or duplicate benchmark case ID")
        ids.add(case["id"])
        if case.get("target") not in ("en", "dv") or not text(case.get("text")) or len(case["text"]) > 2000:
            raise ValueError("Invalid benchmark direction or text length")
        if not isinstance(case.get("markers"), list) or not all(text(marker) for marker in case["markers"]):
            raise ValueError("Invalid benchmark markers")
        if "reference" in case and not all(text(case.get(key)) for key in ("reference", "reviewer", "split_group")):
            raise ValueError("Reference cases require review and split metadata")
    if any("reference" in case for case in cases):
        counts = Counter((case.get("domain"), case["target"]) for case in cases)
        if not all("reference" in case for case in cases) or any(
            counts["legal", lang] < 20 or counts["general", lang] < 1 for lang in ("en", "dv")
        ):
            raise ValueError("Incomplete held-out reference benchmark")
    return cases


def summarize(cases, batches):
    expected = {case["id"]: case for case in cases}
    seen = set()
    groups = defaultdict(list)
    packet = []
    for batch in batches:
        for item in batch["cases"]:
            case_id = item["id"]
            if case_id not in expected or case_id in seen:
                raise ValueError("Unexpected or duplicate result ID")
            seen.add(case_id)
            source = expected[case_id]
            if item["target"] != source["target"]:
                raise ValueError("Result direction mismatch")
            groups[(source["target"], source.get("domain", "smoke"))].append((source, item))
            packet.append({
                "id": case_id, "target": source["target"], "source": source["text"],
                "reference": source.get("reference"), "draft": item["output"],
                "missingMarkers": item["missingMarkers"], "targetScript": item["targetScript"],
            })
    if seen != expected.keys():
        raise ValueError("Benchmark runner omitted case IDs")
    summary = []
    for (target, domain), entries in sorted(groups.items()):
        group = {
            "target": target, "domain": domain, "cases": len(entries),
            "emptyOutputs": sum(not text(item["output"]) for _, item in entries),
            "missingMarkerCases": sum(bool(item["missingMarkers"]) for _, item in entries),
            "wrongScriptCases": sum(not item["targetScript"] for _, item in entries),
        }
        if all("reference" in source for source, _ in entries):
            import sacrebleu
            hypotheses = [item["output"] or "" for _, item in entries]
            references = [[source["reference"] for source, _ in entries]]
            group["chrF"] = sacrebleu.corpus_chrf(hypotheses, references).score
            group["bleu"] = sacrebleu.corpus_bleu(hypotheses, references, tokenize="none").score
        summary.append(group)
    return summary, packet


def run_baseline(checkpoint, fixture, output):
    if output.resolve().is_relative_to(ROOT):
        raise ValueError("Write evaluation outputs outside the repository")
    model = check_checkpoint(checkpoint)
    cases = load_cases(fixture)
    output.mkdir(mode=0o700, parents=True, exist_ok=False)
    batches = []
    # Use the same child process and decoding settings as the existing smoke benchmark.
    with tempfile.TemporaryDirectory() as temporary:
        batch_file = Path(temporary) / "cases.json"
        for start in range(0, len(cases), 4):
            items = cases[start:start + 4]
            batch_file.write_text(canonical([
                {key: item[key] for key in ("id", "target", "text", "markers")} for item in items
            ]), encoding="utf-8")
            result = subprocess.run(
                [sys.executable, str(ROOT / "scripts" / "benchmark-translation.py"), str(checkpoint), str(batch_file)],
                capture_output=True, text=True, timeout=125, check=True,
            )
            batches.append(strict_json(result.stdout))
    groups, packet = summarize(cases, batches)
    seconds = sorted(batch["seconds"] for batch in batches)
    report = {
        "model": model["id"], "revision": model["revision"], "benchmarkSha256": file_sha(fixture),
        "evaluationCodeSha256": file_sha(Path(__file__)),
        "runnerSha256": file_sha(ROOT / "scripts" / "benchmark-translation.py"),
        "decoderSha256": file_sha(ROOT / "scripts" / "translate-local.py"),
        "runtime": {"python": platform.python_version(), "machine": platform.machine(),
                    "cpuAvailable": len(os.sched_getaffinity(0)), "inferenceThreads": 2},
        "hasHumanReferences": "reference" in cases[0], "humanScoring": "pending",
        "promotion": "disabled", "groups": groups,
        "batchSeconds": {"p50": statistics.median(seconds), "p95": statistics.quantiles(
            seconds, n=100, method="inclusive"
        )[94] if len(seconds) > 1 else seconds[0]},
        "totalCpuSeconds": sum(batch["cpuSeconds"] for batch in batches),
        "peakRssKiB": max(batch["peakRssKiB"] for batch in batches),
        "checkpointBytes": (checkpoint / "model.safetensors").stat().st_size,
    }
    (output / "review-packet.jsonl").write_text(
        "".join(canonical(row) + "\n" for row in packet), encoding="utf-8"
    )
    (output / "report.json").write_text(canonical(report) + "\n", encoding="utf-8")
    return report


def evaluate_candidate(args):
    """Evaluate a separately authorized pilot checkpoint on the frozen reference set."""
    import torch
    from peft import LoraConfig, TaskType, get_peft_model, get_peft_model_state_dict, set_peft_model_state_dict
    from safetensors.torch import load_file
    from transformers import AutoTokenizer, MT5ForConditionalGeneration, T5ForConditionalGeneration
    from train import Config, TARGETS, preflight, private_path, verified_file, verify_base

    started = time.monotonic()
    output = private_path(args.output)
    checkpoint = private_path(args.checkpoint)
    state = strict_json((checkpoint / "run.json").read_text(encoding="utf-8"))
    if state.get("mode") != "real-data-pilot":
        raise ValueError("Only formal pilot checkpoints are eligible for comparative evaluation")
    identity = state["identity"]
    config = Config(**identity["config"]).validate()
    _, corpus_sha = preflight(args.corpus, args.registry, config)
    if corpus_sha != identity["corpus_sha256"]:
        raise ValueError("Candidate must be evaluated on the original frozen corpus")
    base = verify_base(args.base, identity)
    adapter_path = checkpoint / "adapter_model.safetensors"
    verified_file(adapter_path, state["files"]["adapter_model.safetensors"])
    cases_path = args.corpus / "benchmark.json"
    cases = load_cases(cases_path)

    torch.set_num_threads(2)
    tokenizer = AutoTokenizer.from_pretrained(base, local_files_only=True, trust_remote_code=False)
    model_type = strict_json((base / "config.json").read_text(encoding="utf-8"))["model_type"]
    model_class = MT5ForConditionalGeneration if model_type == "mt5" else T5ForConditionalGeneration
    model = get_peft_model(model_class.from_pretrained(base, local_files_only=True, use_safetensors=True), LoraConfig(
        task_type=TaskType.SEQ_2_SEQ_LM, target_modules=list(TARGETS), r=config.lora_rank,
        lora_alpha=config.lora_alpha, lora_dropout=config.lora_dropout, bias="none",
    ))
    adapter = load_file(adapter_path)
    expected = get_peft_model_state_dict(model)
    if adapter.keys() != expected.keys() or any(adapter[key].shape != expected[key].shape for key in expected):
        raise ValueError("Candidate adapter tensors do not match the base")
    set_peft_model_state_dict(model, adapter)
    model.eval()
    results, segment_seconds = [], []
    with torch.inference_mode():
        for case in cases:
            if time.monotonic() - started >= args.max_seconds:
                raise TimeoutError("Candidate evaluation wall-time budget reached")
            target = case["target"]
            source = "en" if target == "dv" else "dv"
            prompt = f"translate {source} to {target}: {normalized(case['text'])}"
            encoded = tokenizer(prompt, return_tensors="pt")
            before = time.monotonic()
            draft = None
            status = "oversize"
            if encoded["input_ids"].shape[1] <= config.max_input_tokens:
                tokens = model.generate(
                    **encoded, do_sample=False, max_new_tokens=config.max_target_tokens,
                    max_time=min(30, max(0.01, args.max_seconds - (before - started))),
                )[0]
                status = "incomplete"
                if tokens[-1].item() == tokenizer.eos_token_id:
                    draft = tokenizer.decode(tokens, skip_special_tokens=True).strip()
                    status = "produced" if draft else "empty"
            segment_seconds.append(time.monotonic() - before)
            results.append({
                "id": case["id"], "target": target, "output": draft, "status": status,
                "missingMarkers": [marker for marker in case["markers"]
                    if not re.search(r"(?<!\d)" + re.escape(marker) + r"(?!\d)", draft or "")],
                "targetScript": bool((THAANA if target == "dv" else LATIN).search(draft or "")),
            })
    groups, packet = summarize(cases, [{"cases": results}])
    statuses = {item["id"]: item["status"] for item in results}
    for row in packet:
        row["status"] = statuses[row["id"]]
    report = {
        "model": identity["model"], "revision": identity["revision"], "license": identity["license"],
        "adapterSha256": file_sha(adapter_path), "checkpointManifestSha256": file_sha(checkpoint / "run.json"),
        "benchmarkSha256": file_sha(cases_path), "groups": groups, "promotion": "disabled",
        "humanScoring": "pending", "evaluationCodeSha256": file_sha(Path(__file__)),
        "totalSeconds": time.monotonic() - started,
        "segmentSeconds": {"p50": statistics.median(segment_seconds),
                           "p95": statistics.quantiles(segment_seconds, n=100, method="inclusive")[94]},
        "peakRssKiB": resource.getrusage(resource.RUSAGE_SELF).ru_maxrss,
    }
    output.mkdir(mode=0o700, parents=True, exist_ok=False)
    (output / "report.json").write_text(canonical(report) + "\n", encoding="utf-8")
    (output / "review-packet.jsonl").write_text(
        "".join(canonical(row) + "\n" for row in packet), encoding="utf-8"
    )
    return report


def tokenizer_report(fixture, sentencepiece_path):
    from sentencepiece import SentencePieceProcessor
    from transformers import ByT5Tokenizer

    cases = load_cases(fixture)
    samples = [case["text"] for case in cases if THAANA.search(case["text"])]
    if not samples:
        raise ValueError("Tokenizer check needs actual Thaana text")
    processor = SentencePieceProcessor(model_file=str(sentencepiece_path))
    byte_tokenizer = ByT5Tokenizer()
    reports = []
    for name, encode, decode, unknown in (
        ("sentencepiece", lambda value: processor.encode(value, out_type=int), processor.decode, processor.unk_id()),
        ("byt5-byte-tokenizer", lambda value: byte_tokenizer.encode(value, add_special_tokens=False),
         lambda tokens: byte_tokenizer.decode(tokens, clean_up_tokenization_spaces=False), byte_tokenizer.unk_token_id),
    ):
        pieces = [encode(sample) for sample in samples]
        reports.append({
            "tokenizer": name, "samples": len(samples),
            "unknownTokens": sum(tokens.count(unknown) for tokens in pieces),
            "roundTripFailures": sum(
                normalized(decode(tokens)) != normalized(sample)
                for sample, tokens in zip(samples, pieces, strict=True)
            ),
            "meanTokensPerWhitespaceWord": (
                sum(map(len, pieces)) / sum(len(sample.split()) for sample in samples)
            ),
        })
    return {"fixtureSha256": file_sha(fixture), "sentencepieceSha256": file_sha(sentencepiece_path), "results": reports}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    baseline = commands.add_parser("baseline")
    baseline.add_argument("--checkpoint", required=True, type=Path)
    baseline.add_argument("--input", required=True, type=Path)
    baseline.add_argument("--output", required=True, type=Path)
    candidate = commands.add_parser("candidate")
    for option in ("checkpoint", "base", "corpus", "registry", "output"):
        candidate.add_argument(f"--{option}", required=True, type=Path)
    candidate.add_argument("--max-seconds", type=int, choices=range(1, 7201), default=1800, metavar="1..7200")
    tokenizer = commands.add_parser("tokenizer")
    tokenizer.add_argument("--sentencepiece", required=True, type=Path)
    tokenizer.add_argument("--input", required=True, type=Path)
    args = parser.parse_args()
    try:
        if args.command == "baseline":
            report = run_baseline(args.checkpoint, args.input, args.output)
        elif args.command == "candidate":
            os.environ.update(HF_HUB_OFFLINE="1", TRANSFORMERS_OFFLINE="1")
            report = evaluate_candidate(args)
        else:
            report = tokenizer_report(args.input, args.sentencepiece)
        print(canonical(report))
        return 0
    except (OSError, ValueError, subprocess.SubprocessError, ImportError, RuntimeError, KeyError, TypeError) as error:
        print(f"Evaluation failed: {error if type(error) is ValueError else type(error).__name__}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
