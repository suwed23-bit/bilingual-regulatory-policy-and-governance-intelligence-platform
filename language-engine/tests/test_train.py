import json
from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from corpus import canonical, file_sha, freeze
from test_corpus import approval
from train import Config, encode_pairs, load_config, pad_batch, pair_at, preflight, read_approval, verified_file

ROOT = Path(__file__).resolve().parents[1]


class Tokenizer:
    def encode(self, value, add_special_tokens):
        assert add_special_tokens
        return [ord(char) for char in value] + [1]


class TrainTest(unittest.TestCase):
    def setUp(self):
        self.config = load_config(ROOT / "manifests" / "ple-0.2.json")

    def test_bounds(self):
        with self.assertRaisesRegex(ValueError, "max_steps"):
            Config(**{**vars(self.config), "max_steps": 201}).validate()

    def test_balanced_direction_and_padding(self):
        example = {"en": "Line 14.", "dv": "ލައިން 14."}
        encoded = encode_pairs([example], Tokenizer(), self.config)
        first, second = encoded[0]
        self.assertIn("translate dv to en:", "".join(map(chr, first[0])))
        self.assertIn("translate en to dv:", "".join(map(chr, second[0])))
        batch = pad_batch([([4], [8, 9]), ([5, 6], [10])], 0)
        self.assertEqual(batch, {
            "input_ids": [[4, 0], [5, 6]], "attention_mask": [[1, 0], [1, 1]],
            "labels": [[8, 9], [10, -100]],
        })

    def test_reject_oversize_without_truncating(self):
        with self.assertRaisesRegex(ValueError, "Oversize"):
            encode_pairs([{"en": "A" * 300, "dv": "ލައިން"}], Tokenizer(), self.config)

    def test_sampling_reproducible_and_without_replacement_per_epoch(self):
        order = [pair_at(9, index, 40) for index in range(18)]
        self.assertEqual(order, [pair_at(9, index, 40) for index in range(18)])
        self.assertEqual(sorted(order[:9]), list(range(9)))
        self.assertEqual(sorted(order[9:]), list(range(9)))

    def fixture(self, path, leak=False, rights=True):
        registry_path = path / "sources.json"
        source = approval()
        source["permissions"]["commercial"] = rights
        registry_path.write_text(canonical({"version": 1, "sources": [source]}), encoding="utf-8")
        splits = {}
        for split, numbers in (("train", [0]), ("validation", [1]), ("test", list(range(2, 23)))):
            splits[split] = [{
                "en": f"Synthetic line {i}.", "dv": f"ލައިން {i}.", "domain": "general" if i == 22 else "legal",
                "split": split, "split_group": "test-leak" if leak else f"family-{i}",
                "document_id": "synthetic-rule" if split != "validation" else "duplicate-rule",
                "pair_id": str(i), "version": "v1", "source_id": "fixture", "rights_evidence": "fixture evidence",
                "reviewer": "synthetic verification stub",
                "quality": "human-reference" if split == "test" else "human-reviewed",
                "entities": {"en": [], "dv": []},
            } for i in numbers]
            for row in splits[split]:
                if split == "test":
                    row["document_id"] = "test-rule"
            (path / f"{split}.jsonl").write_text(
                "".join(canonical(row) + "\n" for row in splits[split]), encoding="utf-8"
            )
        source["document_versions"]["test-rule"] = ["v1"]
        registry_path.write_text(canonical({"version": 1, "sources": [source]}), encoding="utf-8")
        benchmark = path / "benchmark.json"
        benchmark.write_text(canonical(freeze(splits["test"])), encoding="utf-8")
        manifest = {
            "researchEvaluation": False, "registrySha256": file_sha(registry_path),
            "pipelineSha256": file_sha(ROOT / "corpus.py"),
            "splits": {split: len(rows) for split, rows in splits.items()},
            "artifacts": {name: file_sha(path / name) for name in
                          ("train.jsonl", "validation.jsonl", "test.jsonl", "benchmark.json")},
        }
        (path / "manifest.json").write_text(canonical(manifest), encoding="utf-8")
        return registry_path

    def test_corpus_preflight_and_tamper_detection(self):
        with tempfile.TemporaryDirectory() as temporary:
            path = Path(temporary)
            registry_path = self.fixture(path)
            splits, _ = preflight(path, registry_path, self.config)
            self.assertEqual([len(splits[key]) for key in ("train", "validation", "test")], [1, 1, 21])
            (path / "train.jsonl").write_text("", encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "hash mismatch"):
                preflight(path, registry_path, self.config)

    def test_preflight_rejects_leakage_and_disallowed_rights(self):
        for options, issue in (({"leak": True}, "leakage"), ({"rights": False}, "rights")):
            with tempfile.TemporaryDirectory() as temporary:
                path = Path(temporary)
                registry_path = self.fixture(path, **options)
                with self.assertRaisesRegex(ValueError, issue):
                    preflight(path, registry_path, self.config)

    def test_personal_lane_requires_separate_splits_and_never_enters_formal_preflight(self):
        with tempfile.TemporaryDirectory() as temporary:
            path = Path(temporary)
            registry_path = self.fixture(path, rights=False)
            manifest_path = path / "manifest.json"
            manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
            with self.assertRaisesRegex(ValueError, "training lane"):
                preflight(path, registry_path, self.config, personal=True)
            manifest["mode"] = "personal-experiment"
            del manifest["splits"]["test"]
            for name in ("test.jsonl", "benchmark.json"):
                del manifest["artifacts"][name]
                (path / name).unlink()
            quarantine = path / "quarantine.jsonl"
            quarantine.write_text("", encoding="utf-8")
            manifest["artifacts"][quarantine.name] = file_sha(quarantine)
            for split in ("train", "validation"):
                artifact = path / f"{split}.jsonl"
                row = json.loads(artifact.read_text(encoding="utf-8"))
                row.update(quality="owner-checked", reviewer=None)
                artifact.write_text(canonical(row) + "\n", encoding="utf-8")
                manifest["artifacts"][artifact.name] = file_sha(artifact)
            manifest_path.write_text(canonical(manifest), encoding="utf-8")
            splits, _ = preflight(path, registry_path, self.config, personal=True)
            self.assertEqual(set(splits), {"train", "validation"})
            with self.assertRaisesRegex(ValueError, "training lane"):
                preflight(path, registry_path, self.config)
            source_registry = json.loads(registry_path.read_text(encoding="utf-8"))
            source_registry["sources"][0]["permissions"]["evaluation"] = False
            registry_path.write_text(canonical(source_registry), encoding="utf-8")
            manifest["registrySha256"] = file_sha(registry_path)
            manifest_path.write_text(canonical(manifest), encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "rights"):
                preflight(path, registry_path, self.config, personal=True)

    def test_approval_binding_and_artifact_integrity(self):
        with tempfile.TemporaryDirectory() as temporary:
            approval_path = Path(temporary) / "approval.json"
            record = {name: "test stub" for name in (
                "owner_approval", "rights_review", "base_model", "base_revision", "base_license", "base_license_evidence"
            )}
            record.update(scope="ple-0.2-real-training", corpus_manifest_sha256="a" * 64,
                          config_sha256="b" * 64, compute_ceiling_usd=0)
            approval_path.write_text(json.dumps(record), encoding="utf-8")
            self.assertEqual(read_approval(approval_path, "a" * 64, "b" * 64), record)
            with self.assertRaisesRegex(ValueError, "owner-approved run"):
                read_approval(approval_path, "c" * 64, "b" * 64)
            verified_file(approval_path, file_sha(approval_path))
            with self.assertRaisesRegex(ValueError, "hash mismatch"):
                verified_file(approval_path, "f" * 64)
