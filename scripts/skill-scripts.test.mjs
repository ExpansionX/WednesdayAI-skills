// Smoke tests for scripts that skills ship (moved from WednesdayAI-core with the skills).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

test("sherpa-onnx-tts bin loads as ESM and prints usage when env is missing", () => {
  const script = fileURLToPath(new URL("../skills/sherpa-onnx-tts/bin/sherpa-onnx-tts", import.meta.url));
  const result = spawnSync(process.execPath, [script], {
    encoding: "utf8",
    env: { PATH: process.env.PATH },
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Missing runtime\/model directory\./);
  assert.match(result.stderr, /Usage: sherpa-onnx-tts/);
  assert.doesNotMatch(result.stderr, /require is not defined in ES module scope/);
});
