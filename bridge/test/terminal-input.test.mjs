import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { readHiddenInput } from "../src/terminal-input.mjs";

class FakeInput extends EventEmitter {
  isTTY = true;
  rawMode = false;
  resumed = false;
  paused = false;
  setRawMode(value) { this.rawMode = value; }
  resume() { this.resumed = true; }
  pause() { this.paused = true; }
}

function outputSink() {
  const writes = [];
  return { writes, write(value) { writes.push(value); } };
}

test("reads hidden UTF-8 input and restores terminal mode without echoing it", async () => {
  const input = new FakeInput();
  const output = outputSink();
  const pending = readHiddenInput("Passphrase: ", { input, output });
  input.emit("data", Buffer.from("sëcret-value\n", "utf8"));
  assert.equal(await pending, "sëcret-value");
  assert.equal(input.rawMode, false);
  assert.equal(input.resumed, true);
  assert.equal(input.paused, true);
  assert.deepEqual(output.writes, ["Passphrase: ", "\n"]);
});

test("supports backspace while collecting a hidden passphrase", async () => {
  const input = new FakeInput();
  const output = outputSink();
  const pending = readHiddenInput("Secret: ", { input, output });
  input.emit("data", Buffer.from("abc\u007fd\r", "utf8"));
  assert.equal(await pending, "abd");
  assert.equal(input.rawMode, false);
});

test("cancels on Ctrl+C and restores terminal mode", async () => {
  const input = new FakeInput();
  const output = outputSink();
  const pending = readHiddenInput("Secret: ", { input, output });
  input.emit("data", Buffer.from("\u0003", "utf8"));
  await assert.rejects(pending, /cancelled/);
  assert.equal(input.rawMode, false);
  assert.equal(input.paused, true);
});

test("refuses hidden input when no interactive raw-mode terminal exists", async () => {
  const input = new FakeInput();
  input.isTTY = false;
  await assert.rejects(
    () => readHiddenInput("Secret: ", { input, output: outputSink() }),
    /interactive_terminal_required_for_secret_input/,
  );
});
