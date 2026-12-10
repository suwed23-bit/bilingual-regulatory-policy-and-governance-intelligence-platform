"""Offline, rights-gated preparation of pre-segmented bilingual JSONL."""
import argparse
from collections import Counter, defaultdict
import datetime as dt
import hashlib
import json
from pathlib import Path
import re
import sys
import unicodedata
from urllib.parse import urlsplit


def canonical(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"))


def digest(value):
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def text(value):
    return isinstance(value, str) and bool(value.strip()) and not any(
        unicodedata.category(char) == "Cs" for char in value
    )


def file_sha(path):
    with path.open("rb") as handle:
        return hashlib.file_digest(handle, "sha256").hexdigest()


def strict_json(raw):
    def object_hook(items):
        value = dict(items)
        if len(items) != len(value):
            raise ValueError("Duplicate JSON property")
        return value

    return json.loads(raw, object_pairs_hook=object_hook)


def registry(path):
    data = strict_json(path.read_text(encoding="utf-8"))
    if not isinstance(data, dict) or data.get("version") != 1 or not isinstance(data.get("sources"), list):
        raise ValueError("Expected a version 1 source registry")
    result = {}
    for source in data["sources"]:
        if not isinstance(source, dict) or not all(text(source.get(key)) for key in ("id", "url", "publisher")):
            raise ValueError("Invalid registry source")
        uri = urlsplit(source["url"])
        if uri.scheme != "https" or not uri.hostname or uri.username or uri.password:
            raise ValueError("Source URL must be HTTPS without credentials")
        if source["id"] in result or source.get("status") not in ("pending", "approved", "denied"):
            raise ValueError("Duplicate source or invalid rights status")
        if source["status"] == "approved":
            validate_approval(source)
        result[source["id"]] = source
    return result


def validate_approval(source):
    fields = ("retrieved", "provenance", "dataset_license", "underlying_license", "attribution", "reviewer", "evidence")
    if not all(text(source.get(key)) for key in fields):
        raise ValueError("An approved source requires rights evidence and attribution")
    dt.date.fromisoformat(source["retrieved"])
    covered = source.get("document_versions")
    if not isinstance(covered, dict) or not covered or any(
        not text(document) or not isinstance(versions, list) or not versions
        or not all(text(version) for version in versions)
        for document, versions in covered.items()
    ):
        raise ValueError("Approved rights must cover named document versions")
    permissions = source.get("permissions")
    expected = {"training", "evaluation", "commercial", "redistribution"}
    if not isinstance(permissions, dict) or set(permissions) != expected or any(
        type(value) is not bool for value in permissions.values()
    ):
        raise ValueError("Approved rights require explicit permissions")


def jsonl(path):
    with path.open("rb") as stream:
        line = 0
        while raw := stream.readline(65_537):
            line += 1
            if len(raw) > 65_536:
                while raw and not raw.endswith(b"\n"):
                    raw = stream.readline(65_537)
                yield line, None
                continue
            try:
                row = strict_json(raw.decode("utf-8"))
                yield line, row if isinstance(row, dict) else None
            except (UnicodeError, ValueError):
                yield line, None


def normalized(value):
    return re.sub(r"\s+", " ", unicodedata.normalize("NFC", value)).strip()


THAANA = re.compile(r"[\u0780-\u07a5]")
LATIN = re.compile(r"[A-Za-z]")
PRIVATE = re.compile(r"[^\s@]+@[^\s@]+\.[A-Za-z]{2,}|\+\d[\d ()-]{7,}\d|\bA\d{6}\b", re.IGNORECASE)
NUMBERS = re.compile(r"[+-]?\d+(?:[.,]\d+)*(?:\s*%)?")


def numeric_tokens(value):
    return Counter(
        "".join(str(unicodedata.decimal(char)) if char.isdecimal() else char for char in token.replace(" ", ""))
        for token in NUMBERS.findall(value)
    )


KEYS = ("source_id", "document_id", "version", "family", "anchor", "en", "dv")
QUALITIES = ("human-reviewed", "human-reference", "synthetic", "machine", "owner-checked")


def disposition(row, sources, purpose, commercial, personal=False):
    if row is None:
        return "invalid_json_or_utf8"
    if not all(text(row.get(key)) for key in KEYS):
        return "missing_fields"
    source = sources.get(row["source_id"])
    if not source or source["status"] != "approved":
        return "source_not_approved"
    permissions = source["permissions"]
    if not permissions[purpose] or (commercial and not permissions["commercial"]):
        return "rights_not_granted"
    if row["version"] not in source["document_versions"].get(row["document_id"], []):
        return "version_not_cleared"
    if row.get("privacy_review") != "cleared" or any(PRIVATE.search(row[lang]) for lang in ("en", "dv")):
        return "privacy_review_required"
    if row.get("quality") not in QUALITIES or row.get("domain") not in ("legal", "general"):
        return "unclassified_pair"
    confidence = row.get("alignment")
    if type(confidence) not in (int, float) or not 0.9 <= confidence <= 1 or row.get("truncated") is not False:
        return "alignment_review_required"
    if not THAANA.search(row["dv"]) or not LATIN.search(row["en"]):
        return "script_mismatch"
    if any(len(row[lang]) > 2000 or "\ufffd" in row[lang] or "\x00" in row[lang]
           or any(unicodedata.category(char) == "Cs" for char in row[lang]) for lang in ("en", "dv")):
        return "damaged_or_oversized"
    if numeric_tokens(row["en"]) != numeric_tokens(row["dv"]):
        return "numeric_mismatch"
    for lang in ("en", "dv"):
        anchors = row.get("entities", {}).get(lang) if isinstance(row.get("entities"), dict) else None
        if not isinstance(anchors, list) or not all(text(name) and name in row[lang] for name in anchors):
            return "entity_review_required"
    if purpose == "evaluation" and (
        row["quality"] != "human-reference" or not text(row.get("reviewer")) or row.get("reference_approved") is not True
    ):
        return "reference_not_approved"
    if purpose == "training" and row["quality"] != ("owner-checked" if personal else "human-reviewed"):
        return "training_review_required"
    return None


def fold(value):
    return normalized(value).casefold()


def fingerprint(value):
    # Character shingles retain word order and work for both scripts.
    shingles = {value[index:index + 4] for index in range(len(value) - 3)}
    score = [0] * 64
    for shingle in sorted(shingles):
        bits = int(digest(shingle)[:16], 16)
        for index in range(64):
            score[index] += 1 if bits & (1 << index) else -1
    return sum(1 << index for index, count in enumerate(score) if count > 0)


class DuplicateIndex:
    """Detect exact duplicates and near duplicates with bounded candidate buckets."""

    def __init__(self):
        self.exact = {}
        self.buckets = defaultdict(list)

    def keys(self, lang, bits):
        return [(lang, block, (bits >> (16 * block)) & 0xFFFF) for block in range(4)]

    def match(self, row):
        for lang in ("en", "dv"):
            value = fold(row[lang])
            key = (lang, value)
            if key in self.exact:
                previous = self.exact[key]
                other = "en" if lang == "dv" else "dv"
                return "duplicate" if fold(previous[other]) == fold(row[other]) else "conflicting_alignment"
            if len(value) < 24:
                continue
            bits = fingerprint(value)
            for block in self.keys(lang, bits):
                bucket = self.buckets[block]
                if len(bucket) >= 64:
                    return "near_duplicate_review_required"
                if any((bits ^ previous).bit_count() <= 3 for previous in bucket):
                    return "near_duplicate_review_required"
        return None

    def add(self, row):
        for lang in ("en", "dv"):
            value = fold(row[lang])
            self.exact[(lang, value)] = row
            if len(value) >= 24:
                bits = fingerprint(value)
                for key in self.keys(lang, bits):
                    self.buckets[key].append(bits)


def split_bucket(family, seed):
    return int(digest(canonical([seed, family]))[:8], 16) % 100


ALIGNMENT_METADATA = ("domain", "quality", "alignment", "privacy_review", "truncated", "reviewer", "reference_approved")


def align(english_rows, dhivehi_rows):
    """Join only unique, exact source/version/family/anchor identities."""
    reject = Counter()

    def index(rows, language):
        indexed = {}
        ambiguous = set()
        for _, row in rows:
            if not row or not all(text(row.get(key)) for key in (*KEYS[:5], "text")):
                reject[f"invalid_{language}"] += 1
                continue
            key = tuple(row[field] for field in KEYS[:5])
            if key in indexed or key in ambiguous:
                reject[f"ambiguous_{language}"] += 2 if key in indexed else 1
                indexed.pop(key, None)
                ambiguous.add(key)
            else:
                indexed[key] = row
        return indexed

    english = index(english_rows, "en")
    dhivehi = index(dhivehi_rows, "dv")
    reject["unmatched_en"] = len(english.keys() - dhivehi.keys())
    reject["unmatched_dv"] = len(dhivehi.keys() - english.keys())
    pairs = []
    for key in sorted(english.keys() & dhivehi.keys()):
        left, right = english[key], dhivehi[key]
        metadata = {field: left.get(field) for field in ALIGNMENT_METADATA}
        if metadata != {field: right.get(field) for field in ALIGNMENT_METADATA}:
            reject["mismatched_review_metadata"] += 1
            continue
        pairs.append({
            **dict(zip(KEYS[:5], key, strict=True)),
            **metadata, "en": left["text"], "dv": right["text"],
            "entities": {"en": left.get("entities"), "dv": right.get("entities")},
        })
    return pairs, {reason: count for reason, count in reject.items() if count}


def bounded_rows(path, max_records):
    if not 1 <= max_records <= 10_000:
        raise ValueError("Record cap must be between 1 and 10,000")
    if path.stat().st_size > 64 * 1024 * 1024:
        raise ValueError("Input file exceeds 64 MiB")
    rows = []
    for item in jsonl(path):
        if len(rows) == max_records:
            raise ValueError("Input exceeds record cap; preserve a single split manifest")
        rows.append(item)
    return rows


def prepare(rows, sources, seed, research_evaluation=False, personal=False):
    eligible, rejected = [], []
    for line, row in rows:
        quality = row.get("quality") if row else None
        purpose = "evaluation" if quality == "human-reference" else "training"
        if personal and quality != "owner-checked":
            reason = "personal_owner_check_required"
        else:
            commercial = not personal and not (purpose == "evaluation" and research_evaluation)
            reason = disposition(row, sources, purpose, commercial, personal=personal)
        if reason:
            rejected.append({"line": line, "reason": reason})
        else:
            eligible.append((line, row))
    # Unify family aliases that name the same document, including versions
    # imported through different registry sources. Global document IDs are required.
    parents = {}
    documents = {}

    def root(family):
        while family in parents:
            family = parents[family]
        return family

    for _, row in eligible:
        family = root(row["family"])
        previous = root(documents.setdefault(row["document_id"], family))
        if previous != family:
            first, second = sorted((previous, family))
            parents[second] = first

    groups = {}
    for _, row in eligible:
        family = root(row["family"])
        # Hold out the entire family whenever it contains reference material.
        if row["quality"] == "human-reference":
            groups[family] = "test"
        elif family not in groups:
            groups[family] = "validation" if split_bucket(family, seed) < 20 else "train"

    mappings = defaultdict(set)
    for _, row in eligible:
        en, dv = fold(row["en"]), fold(row["dv"])
        mappings[("en", en)].add(dv)
        mappings[("dv", dv)].add(en)

    index = DuplicateIndex()
    accepted = []
    seen_ids = set()
    ordered = sorted(eligible, key=lambda item: (item[1]["quality"] != "human-reference", canonical(item[1])))
    for line, row in ordered:
        family = root(row["family"])
        split = groups[family]
        pair_id = digest(canonical([row[key] for key in KEYS[:5]]))
        if personal and split == "validation" and not sources[row["source_id"]]["permissions"]["evaluation"]:
            reason = "rights_not_granted"
        elif any(len(mappings[(lang, fold(row[lang]))]) > 1 for lang in ("en", "dv")):
            reason = "conflicting_alignment"
        elif split == "test" and row["quality"] != "human-reference":
            reason = "held_out_family"
        elif pair_id in seen_ids:
            reason = "duplicate_pair_identity"
        else:
            reason = index.match(row)
        if reason:
            rejected.append({"line": line, "reason": reason})
            continue
        seen_ids.add(pair_id)
        index.add(row)
        record = {key: row[key] for key in (*KEYS, "domain", "quality", "alignment", "entities")}
        record.update(
            pair_id=pair_id, split=split, split_group=family,
            normalized={lang: normalized(row[lang]) for lang in ("en", "dv")},
            rights_evidence=sources[row["source_id"]]["evidence"],
        )
        if split == "test":
            record["reviewer"] = row["reviewer"]
        accepted.append(record)
    return sorted(accepted, key=lambda row: row["pair_id"]), sorted(rejected, key=lambda item: item["line"])


def freeze(pairs):
    cases = []
    for pair in pairs:
        if pair["split"] != "test":
            continue
        for target, source in (("en", "dv"), ("dv", "en")):
            cases.append({
                "id": f"{pair['pair_id']}:{target}", "target": target,
                "text": pair[source], "reference": pair[target],
                "domain": pair["domain"], "reviewer": pair["reviewer"],
                "split_group": pair["split_group"], "source_id": pair["source_id"],
                "markers": sorted(set(NUMBERS.findall(pair[source]) + pair["entities"][target])),
            })
    counts = Counter((case["domain"], case["target"]) for case in cases)
    if any(counts["legal", lang] < 20 or counts["general", lang] == 0 for lang in ("en", "dv")):
        raise ValueError("Benchmark requires 20 approved legal references and a separate general set per direction")
    return cases


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    validate = commands.add_parser("validate")
    validate.add_argument("--registry", type=Path, required=True)
    align_command = commands.add_parser("align")
    align_command.add_argument("--registry", type=Path, required=True)
    align_command.add_argument("--english", type=Path, required=True)
    align_command.add_argument("--dhivehi", type=Path, required=True)
    align_command.add_argument("--output", type=Path, required=True)
    align_command.add_argument("--max-records", type=int, default=10_000)
    build = commands.add_parser("build")
    build.add_argument("--registry", type=Path, required=True)
    build.add_argument("--input", type=Path, required=True)
    build.add_argument("--output", type=Path, required=True)
    build.add_argument("--seed", type=int, default=20261207)
    build.add_argument("--research-evaluation", action="store_true",
                       help="Accept research-only rights for held-out evaluation references")
    build.add_argument("--max-records", type=int, default=10_000)
    build.add_argument("--freeze", action="store_true")
    build.add_argument("--personal-experiment", action="store_true")
    args = parser.parse_args()
    try:
        sources = registry(args.registry)
        if args.command == "validate":
            print(canonical(dict(Counter(source["status"] for source in sources.values()))))
            return 0
        project = Path(__file__).resolve().parent.parent
        if args.output.resolve().is_relative_to(project):
            raise ValueError("Write corpus outputs outside the repository")
        if args.command == "align":
            pairs, quarantine = align(
                bounded_rows(args.english, args.max_records), bounded_rows(args.dhivehi, args.max_records)
            )
            cleared = []
            counts = Counter(quarantine)
            for pair in pairs:
                purpose = "evaluation" if pair["quality"] == "human-reference" else "training"
                reason = disposition(pair, sources, purpose, commercial=False)
                if reason:
                    counts[reason] += 1
                else:
                    cleared.append(pair)
            args.output.mkdir(mode=0o700, parents=True, exist_ok=False)
            (args.output / "aligned.jsonl").write_text(
                "".join(canonical(row) + "\n" for row in cleared), encoding="utf-8"
            )
            report = {
                "matched": len(pairs), "accepted": len(cleared), "quarantine": dict(counts),
                "englishSha256": file_sha(args.english), "dhivehiSha256": file_sha(args.dhivehi),
                "registrySha256": file_sha(args.registry),
                "outputSha256": file_sha(args.output / "aligned.jsonl"),
            }
            (args.output / "manifest.json").write_text(canonical(report) + "\n", encoding="utf-8")
            print(canonical(report))
            return 0
        rows = bounded_rows(args.input, args.max_records)
        if args.personal_experiment and (args.freeze or args.research_evaluation):
            raise ValueError("Personal experiments do not produce formal benchmarks")
        pairs, rejected = prepare(rows, sources, args.seed, args.research_evaluation, args.personal_experiment)
        benchmark = freeze(pairs) if args.freeze else None
        artifacts = {
            split + ".jsonl": "".join(canonical(row) + "\n" for row in pairs if row["split"] == split)
            for split in (("train", "validation") if args.personal_experiment else ("train", "validation", "test"))
        }
        artifacts["quarantine.jsonl"] = "".join(canonical(item) + "\n" for item in rejected)
        if benchmark is not None:
            artifacts["benchmark.json"] = canonical(benchmark) + "\n"
        manifest = {
            "seed": args.seed,
            "researchEvaluation": args.research_evaluation,
            "pipelineSha256": file_sha(Path(__file__)),
            "registrySha256": file_sha(args.registry),
            "inputSha256": file_sha(args.input),
            "splits": dict(Counter(row["split"] for row in pairs)),
            "quarantine": dict(Counter(item["reason"] for item in rejected)),
            "artifacts": {name: digest(value) for name, value in artifacts.items()},
        }
        if args.personal_experiment:
            manifest["mode"] = "personal-experiment"
            if set(manifest["splits"]) != {"train", "validation"}:
                raise ValueError("Personal experiments require separate training and validation families")
        args.output.mkdir(mode=0o700, parents=True, exist_ok=False)
        for name, value in artifacts.items():
            (args.output / name).write_text(value, encoding="utf-8")
        (args.output / "manifest.json").write_text(canonical(manifest) + "\n", encoding="utf-8")
        print(canonical(manifest))
        return 0
    except (OSError, ValueError) as error:
        print(f"Corpus operation failed: {error if type(error) is ValueError else type(error).__name__}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
