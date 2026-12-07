from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from evaluate import check_checkpoint, summarize


class EvaluateTest(unittest.TestCase):
    def test_missing_ids_cannot_pass(self):
        with self.assertRaisesRegex(ValueError, "omitted"):
            summarize([{"id": "segment", "target": "dv", "text": "Synthetic."}], [])

    def test_empty_outputs_are_counted(self):
        cases = [{"id": "segment", "target": "dv", "text": "Synthetic."}]
        results = [{"cases": [
            {"id": "segment", "target": "dv", "output": None,
             "targetScript": False, "missingMarkers": ["42"]},
        ]}]
        groups, packet = summarize(cases, results)
        self.assertEqual(groups[0]["emptyOutputs"], 1)
        self.assertEqual(groups[0]["wrongScriptCases"], 1)
        self.assertEqual(groups[0]["missingMarkerCases"], 1)
        self.assertIsNone(packet[0]["draft"])

    def test_checkpoint_hash_is_enforced(self):
        with tempfile.TemporaryDirectory() as temporary:
            path = Path(temporary)
            (path / "config.json").write_text("{}", encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "Unexpected baseline asset hash"):
                check_checkpoint(path)


if __name__ == "__main__":
    unittest.main()
