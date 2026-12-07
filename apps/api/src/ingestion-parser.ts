import { Buffer } from "node:buffer";
import { constants } from "node:fs";
import { open } from "node:fs/promises";
import { createHash } from "node:crypto";

type Anchor = { kind: "page" | "line"; number: number; text: string };

async function extract(bytes: Buffer, format: string): Promise<Anchor[]> {
  if (format === "text") {
    const text = new TextDecoder("utf-8", {
      fatal: true,
      ignoreBOM: true,
    }).decode(bytes);
    if (
      !text.trim() ||
      Array.from(text).some((character) => {
        const code = character.charCodeAt(0);
        return (
          (code < 32 && code !== 9 && code !== 10 && code !== 13) ||
          code === 127
        );
      })
    ) {
      throw new Error("Invalid text");
    }
    const lines = text.split(/\r\n|\n|\r/u);
    if (lines.length > 5000) throw new Error("Too many lines");
    return lines.map((line, index) => ({
      kind: "line",
      number: index + 1,
      text: line,
    }));
  }
  if (format !== "pdf") throw new Error("Invalid format");
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = getDocument({
    data: new Uint8Array(bytes),
    useSystemFonts: false,
    disableFontFace: true,
    useWasm: false,
    stopAtErrors: true,
    verbosity: 0,
  });
  try {
    const document = await task.promise;
    if (document.numPages > 40) throw new Error("Too many pages");
    const anchors: Anchor[] = [];
    let total = 0;
    for (let number = 1; number <= document.numPages; number++) {
      const page = await document.getPage(number);
      const content = await page.getTextContent();
      const text = content.items
        .map((item) =>
          "str" in item ? item.str + (item.hasEOL ? "\n" : "") : "",
        )
        .join("")
        .trim();
      total += text.length;
      if (total > 250_000) throw new Error("Too much text");
      anchors.push({ kind: "page", number, text });
      page.cleanup();
    }
    return anchors;
  } finally {
    await task.destroy();
  }
}

console.log = console.error;
console.info = console.error;
console.warn = console.error;

try {
  const [format, path, expectedSize, expectedHash] = process.argv.slice(2);
  if (!path) throw new Error("Missing original");
  const input = await open(
    path,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  let bytes: Buffer;
  try {
    const stat = await input.stat();
    if (
      !stat.isFile() ||
      stat.size < 1 ||
      stat.size > 5 * 1024 * 1024 ||
      stat.size !== Number(expectedSize)
    ) {
      throw new Error("Invalid original");
    }
    bytes = await input.readFile();
  } finally {
    await input.close();
  }
  if (createHash("sha256").update(bytes).digest("hex") !== expectedHash) {
    throw new Error("Original checksum mismatch");
  }
  const result = await extract(bytes, format ?? "");
  const json = JSON.stringify(result);
  if (Buffer.byteLength(json) > 768 * 1024) throw new Error("Too much output");
  process.stdout.write(json);
} catch {
  process.exitCode = 1;
}
