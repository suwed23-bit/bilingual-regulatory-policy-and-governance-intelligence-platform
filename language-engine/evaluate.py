"""Verify and run the local baseline, or measure offline tokenizer coverage."""
import argparse
from collections import Counter, defaultdict
import json
import os
from pathlib import Path
import platform
import statistics
import subprocess
import sys
import tempfile

from corpus import canonical, file_sha, normalized, strict_json, text, THAANA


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
    tokenizer = commands.add_parser("tokenizer")
    tokenizer.add_argument("--sentencepiece", required=True, type=Path)
    tokenizer.add_argument("--input", required=True, type=Path)
    args = parser.parse_args()
    try:
        report = (run_baseline(args.checkpoint, args.input, args.output) if args.command == "baseline"
                  else tokenizer_report(args.input, args.sentencepiece))
        print(canonical(report))
        return 0
    except (OSError, ValueError, subprocess.SubprocessError, ImportError) as error:
        print(f"Evaluation failed: {error if type(error) is ValueError else type(error).__name__}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
