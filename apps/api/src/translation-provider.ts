import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { spawn } from "node:child_process";
import { isAbsolute, resolve } from "node:path";
import { z } from "zod";

export type LocalTranslator = {
  model: string;
  translate(
    text: string,
    target: "en" | "dv",
    signal: AbortSignal,
  ): Promise<string>;
};

const resultSchema = z.object({
  outputs: z.tuple([z.string().trim().min(1).max(8000)]),
});

const modelFiles = {
  "config.json":
    "b367d87f8f81ec0c7447b794edd29d4ca86e02e2309fda28d9d91124f0c79d84",
  "generation_config.json":
    "845873f3fc5fffaa03e5a9188a5a98f4d01d3b13fe9e11ab971b0b9260157341",
  "model.safetensors":
    "78f81b17ec2a176e794990c6bfdd427c02ba8e55ebc754340c9f99e7a6ac8377",
  "special_tokens_map.json":
    "80f4c6c5cf3867d7669ff8aa8f6aebb8a7499322e62d7faae06262d6014edd61",
  "spiece.model":
    "ef78f86560d809067d12bac6c09f19a462cb3af3f54d2b8acbba26e1433125d6",
  "tokenizer_config.json":
    "e0e0bcf80193a9d8c0b24f54db22f4eb70c9b013586c22910782582016a29e5a",
};

export async function localTranslator(
  env: NodeJS.ProcessEnv,
): Promise<LocalTranslator | undefined> {
  if (env.PB_TRANSLATION_EVALUATION !== "true") return undefined;
  const { PB_TRANSLATION_PYTHON: python, PB_TRANSLATION_MODEL_DIR: modelDir } =
    env;
  if (!python || !modelDir || !isAbsolute(python) || !isAbsolute(modelDir))
    throw new Error(
      "Translation evaluation requires absolute runtime and model paths",
    );
  for (const [name, expected] of Object.entries(modelFiles)) {
    const hash = createHash("sha256");
    for await (const chunk of createReadStream(resolve(modelDir, name)))
      hash.update(chunk);
    if (hash.digest("hex") !== expected)
      throw new Error("Unexpected translation model file");
  }
  const script = resolve("scripts/translate-local.py");
  return {
    model:
      "alakxender/mt5-base-dv-en-md@bc9a6a3a183f26618883db9016ab7aa5c9c7ef4a",
    translate(text, target, signal) {
      return new Promise((resolveText, reject) => {
        const child = spawn(python, ["-I", script, modelDir], {
          env: {
            HF_HUB_OFFLINE: "1",
            TRANSFORMERS_OFFLINE: "1",
            OMP_NUM_THREADS: "2",
            OPENBLAS_NUM_THREADS: "2",
            PYTHONUTF8: "1",
          },
          stdio: ["pipe", "pipe", "ignore"],
          signal,
          killSignal: "SIGKILL",
        });
        let output = "";
        let bytes = 0;
        const timer = setTimeout(() => child.kill("SIGKILL"), 30_000);
        child.stdout.on("data", (chunk: string) => {
          bytes += Buffer.byteLength(chunk);
          if (bytes > 48_000) child.kill("SIGKILL");
          else output += chunk;
        });
        child.stdout.setEncoding("utf8");
        child.stdin.on("error", () => child.kill("SIGKILL"));
        child.on("error", reject);
        child.on("close", (code) => {
          clearTimeout(timer);
          try {
            if (code !== 0) throw new Error("Translation process failed");
            resolveText(resultSchema.parse(JSON.parse(output)).outputs[0]);
          } catch (error) {
            reject(error);
          }
        });
        child.stdin.end(JSON.stringify([{ text, target }]));
      });
    },
  };
}
