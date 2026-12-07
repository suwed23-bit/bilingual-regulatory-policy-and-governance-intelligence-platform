import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

ENGINE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ENGINE))
import corpus


def pair(**changes):
    return {
        "source_id": "fixture", "document_id": "synthetic-rule",
        "version": "v1", "family": "synthetic-family", "anchor": "1",
        "en": "Line 42.", "dv": "ލައިން 42.",
        "domain": "legal", "quality": "human-reviewed", "alignment": 1,
        "privacy_review": "cleared", "truncated": False,
        "entities": {"en": [], "dv": []},
        **changes,
    }


def approval(**changes):
    return {
        "id": "fixture", "url": "https://example.invalid/rule", "publisher": "Synthetic test fixture",
        "status": "approved", "retrieved": "2026-12-07", "provenance": "test fixture",
        "dataset_license": "fixture-only", "underlying_license": "fixture-only",
        "attribution": "synthetic test", "reviewer": "test stub", "evidence": "fixture evidence",
        "document_versions": {"synthetic-rule": ["v1", "v2"], "duplicate-rule": ["v1"]},
        "permissions": {"training": True, "evaluation": True, "commercial": True, "redistribution": False},
        **changes,
    }


class CorpusTest(unittest.TestCase):
    def setUp(self):
        self.sources = {"fixture": approval()}

    def test_rights_default_deny_and_version(self):
        unknown = pair(source_id="other")
        self.assertEqual(corpus.disposition(unknown, self.sources, "training", True), "source_not_approved")
        self.assertEqual(
            corpus.disposition(pair(version="v3"), self.sources, "training", True),
            "version_not_cleared",
        )
        self.sources["fixture"]["permissions"]["commercial"] = False
        self.assertEqual(corpus.disposition(pair(), self.sources, "training", True), "rights_not_granted")
        self.sources["fixture"]["status"] = "pending"
        self.assertEqual(corpus.disposition(pair(), self.sources, "training", False), "source_not_approved")

    def test_unverified_metadata_and_private_content_are_rejected(self):
        for changes, reason in (
            ({"en": "author@example.invalid 42"}, "privacy_review_required"),
            ({"dv": "ލައިން 41."}, "numeric_mismatch"),
            ({"dv": "Line 42."}, "script_mismatch"),
            ({"en": "Line 42\ufffd"}, "damaged_or_oversized"),
            ({"alignment": 0.5}, "alignment_review_required"),
            ({"truncated": True}, "alignment_review_required"),
            ({"entities": {"en": ["Maldives"], "dv": []}}, "entity_review_required"),
            ({"quality": "machine"}, "training_review_required"),
            ({"quality": "synthetic"}, "training_review_required"),
            ({"quality": []}, "unclassified_pair"),
        ):
            with self.subTest(changes=changes):
                self.assertEqual(corpus.disposition(pair(**changes), self.sources, "training", True), reason)

    def test_originals_copy_and_id_are_stable(self):
        source = pair(en="Line\t42.  ", dv="ލައިން  ٤٢.")
        rows, rejected = corpus.prepare([(1, source)], self.sources, 4)
        self.assertFalse(rejected)
        self.assertEqual(rows[0]["en"], source["en"])
        self.assertEqual(rows[0]["dv"], source["dv"])
        self.assertEqual(rows[0]["normalized"]["en"], "Line 42.")
        self.assertEqual(len(rows[0]["pair_id"]), 64)

    def test_holdout_precedes_duplicates_and_preserves_version_family(self):
        reference = pair(quality="human-reference", reviewer="test stub", reference_approved=True)
        same_family = pair(version="v2", family="family-alias", anchor="2", en="Second line.", dv="ދެވަނަ ލައިން.")
        duplicate = pair(document_id="duplicate-rule", family="different-family")
        rows, rejected = corpus.prepare([(1, duplicate), (2, same_family), (3, reference)], self.sources, 4)
        self.assertEqual([row["split"] for row in rows], ["test"])
        self.assertEqual([item["reason"] for item in rejected], ["duplicate", "held_out_family"])
        with self.assertRaisesRegex(ValueError, "20 approved legal"):
            corpus.freeze(rows)

    def test_conflicting_targets_quarantined(self):
        rows, rejected = corpus.prepare([
            (1, pair()), (2, pair(anchor="2", dv="ދެވަނަ ލައިން 42.")),
        ], self.sources, 4)
        self.assertFalse(rows)
        self.assertEqual([item["reason"] for item in rejected], ["conflicting_alignment"] * 2)

    def test_near_duplicate_candidates_are_flagged(self):
        index = corpus.DuplicateIndex()
        source = pair(en="The board shall publish the minutes within the prescribed period for independent review.")
        index.add(source)
        changed = dict(source, en=source["en"] + "!", dv="ދެވަނަ ލައިން 42.")
        self.assertEqual(index.match(changed), "near_duplicate_review_required")

    def test_alignment_accepts_only_exact_unambiguous_anchors(self):
        source = pair()
        metadata = {key: source.get(key) for key in (*corpus.KEYS[:5], *corpus.ALIGNMENT_METADATA)}
        left = {**metadata, "text": source["en"], "entities": []}
        right = {**metadata, "text": source["dv"], "entities": []}
        pairs, rejected = corpus.align([(1, left)], [(1, right)])
        self.assertFalse(rejected)
        self.assertEqual(pairs[0]["dv"], source["dv"])
        pairs, rejected = corpus.align([(1,left), (2,left)], [(1,right)])
        self.assertFalse(pairs)
        self.assertEqual(rejected, {"ambiguous_en": 2, "unmatched_dv": 1})

    def test_freeze_builds_both_directions_after_threshold(self):
        # Directly exercise export with test records, without certifying them as human gold.
        rows = []
        for index in range(21):
            rows.append({**pair(), "pair_id": str(index), "split": "test",
                         "split_group": f"synthetic-{index}", "reviewer": "test stub",
                         "domain": "legal" if index < 20 else "general"})
        cases = corpus.freeze(rows)
        self.assertEqual(len(cases), 42)
        self.assertEqual(len({case["id"] for case in cases}), 42)

    def test_cli_reproducible_hashes_and_bad_utf8_quarantine(self):
        with tempfile.TemporaryDirectory() as directory:
            parent = Path(directory)
            source_file = parent / "sources.json"
            source_file.write_text(json.dumps({"version": 1, "sources": [approval()]}), encoding="utf-8")
            pairs = parent / "pairs.jsonl"
            pairs.write_bytes(corpus.canonical(pair()).encode("utf-8") + b"\n\xff\n")
            results = []
            for index in range(2):
                output = parent / str(index)
                result = subprocess.run(
                    [sys.executable, "-B", str(ENGINE / "corpus.py"), "build",
                     "--registry", str(source_file), "--input", str(pairs), "--output", str(output)],
                    capture_output=True, text=True, check=True,
                )
                results.append(json.loads(result.stdout))
                self.assertEqual(output.stat().st_mode & 0o777, 0o700)
            self.assertEqual(results[0], results[1])
            self.assertEqual(results[0]["quarantine"], {"invalid_json_or_utf8": 1})


if __name__ == "__main__":
    unittest.main()
