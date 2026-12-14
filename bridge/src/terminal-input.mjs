import { StringDecoder } from "node:string_decoder";
import { stdin as defaultInput, stderr as defaultOutput } from "node:process";

export async function readHiddenInput(prompt, {
  input = defaultInput,
  output = defaultOutput,
} = {}) {
  if (!input.isTTY || typeof input.setRawMode !== "function") {
    throw new Error("interactive_terminal_required_for_secret_input");
  }
  output.write(prompt);
  input.setRawMode(true);
  input.resume();

  return new Promise((resolve, reject) => {
    const chars = [];
    const decoder = new StringDecoder("utf8");
    let settled = false;
    const cleanup = () => {
      if (settled) return;
      settled = true;
      input.removeListener("data", onData);
      input.setRawMode(false);
      input.pause();
      output.write("\n");
    };
    const onData = (chunk) => {
      for (const char of decoder.write(chunk)) {
        if (char === "\u0003") {
          cleanup();
          reject(new Error("cancelled"));
          return;
        }
        if (char === "\r" || char === "\n") {
          cleanup();
          resolve(chars.join(""));
          return;
        }
        if (char === "\u007f" || char === "\b") {
          chars.pop();
        } else if (char >= " ") {
          chars.push(char);
        }
      }
    };
    input.on("data", onData);
  });
}
