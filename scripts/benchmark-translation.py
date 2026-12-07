"""Run offline translation on a JSON fixture and report mechanical checks for human review."""
import json
import os
from pathlib import Path
import re
import subprocess
import sys

model, fixture = sys.argv[1:]
cases = json.loads(Path(fixture).read_text(encoding="utf-8"))
translator = Path(__file__).with_name("translate-local.py")
env = {
    **os.environ, "HF_HUB_OFFLINE": "1", "TRANSFORMERS_OFFLINE": "1",
    "OMP_NUM_THREADS": "2", "OPENBLAS_NUM_THREADS": "2", "PYTHONUTF8": "1",
}
for start in range(0, len(cases), 4):
    batch = cases[start:start + 4]
    run = subprocess.run(
        [sys.executable, "-I", str(translator), model],
        input=json.dumps(batch), text=True, capture_output=True,
        timeout=120, check=True, env=env,
    )
    result = json.loads(run.stdout)
    print(json.dumps({
        "seconds": result["seconds"], "cpuSeconds": result["cpuSeconds"],
        "peakRssKiB": result["peakRssKiB"],
        "cases": [
            {
                "id": case["id"], "target": case["target"], "output": output,
                "missingMarkers": [
                    marker for marker in case["markers"]
                    if not re.search(r"(?<!\d)" + re.escape(marker) + r"(?!\d)", output or "")
                ],
                "targetScript": bool(re.search(
                    r"[\u0780-\u07bf]" if case["target"] == "dv" else r"[A-Za-z]", output or ""
                )),
            }
            for case, output in zip(batch, result["outputs"], strict=True)
        ],
    }, ensure_ascii=False), flush=True)
