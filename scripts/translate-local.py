"""Run the pinned mT5 checkpoint offline over a bounded JSON batch on stdin."""
import json
import resource
import sys
import time

resource.setrlimit(resource.RLIMIT_AS, (5 * 1024**3, 5 * 1024**3))
resource.setrlimit(resource.RLIMIT_CPU, (100, 100))

import torch
from transformers import MT5ForConditionalGeneration, MT5Tokenizer

torch.set_num_threads(2)
torch.set_num_interop_threads(1)
started = time.monotonic()
requests = json.loads(sys.stdin.read(150_000))
if not isinstance(requests, list) or not 1 <= len(requests) <= 40:
    raise ValueError("Invalid batch")
tokenizer = MT5Tokenizer.from_pretrained(sys.argv[1], local_files_only=True)
model = MT5ForConditionalGeneration.from_pretrained(
    sys.argv[1], local_files_only=True, use_safetensors=True
).eval()

outputs = []
with torch.inference_mode():
    for item in requests:
        text = item["text"]
        target = item["target"]
        if target not in ("dv", "en") or not 1 <= len(text) <= 2000:
            raise ValueError("Invalid input")
        inputs = tokenizer("2" + target + text, return_tensors="pt")
        if inputs.input_ids.shape[1] > 512:
            outputs.append(None)
            continue
        tokens = model.generate(
            **inputs, max_new_tokens=192, num_beams=5, length_penalty=2.5,
            repetition_penalty=1.5, early_stopping=True, no_repeat_ngram_size=2,
        )[0]
        outputs.append(
            tokenizer.decode(tokens, skip_special_tokens=True)
            if tokens[-1].item() == tokenizer.eos_token_id else None
        )
usage = resource.getrusage(resource.RUSAGE_SELF)
print(json.dumps({
    "outputs": outputs, "seconds": time.monotonic() - started,
    "cpuSeconds": usage.ru_utime + usage.ru_stime, "peakRssKiB": usage.ru_maxrss,
}, ensure_ascii=False))
