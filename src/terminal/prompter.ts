import { createInterface } from "node:readline/promises";
import qrcode from "qrcode-terminal";
import type { LoginPrompter } from "../steam/session/login.ts";

/** Plain terminal prompts for the sign-in. The full TUI replaces this in a later milestone. */
export function terminalPrompter(
  input: NodeJS.ReadStream = process.stdin,
  output: NodeJS.WriteStream = process.stdout,
): LoginPrompter {
  return {
    info(message) {
      output.write(`${message}\n`);
    },
    showQr(url) {
      qrcode.generate(url, { small: true }, (art) => output.write(`\n${art}\n`));
    },
    async ask(question, options = {}) {
      if (options.hidden) return askHidden(question, input, output);
      const rl = createInterface({ input, output, terminal: input.isTTY });
      try {
        return await rl.question(question, options.signal ? { signal: options.signal } : {});
      } finally {
        rl.close();
      }
    },
  };
}

/** Reads a line without echoing it, for passwords. */
function askHidden(
  question: string,
  input: NodeJS.ReadStream,
  output: NodeJS.WriteStream,
): Promise<string> {
  output.write(question);
  if (!input.isTTY) {
    // Piped input: read one line as is.
    const rl = createInterface({ input, terminal: false });
    return rl.question("").finally(() => rl.close());
  }
  return new Promise((resolve, reject) => {
    let value = "";
    input.setRawMode(true);
    input.resume();
    input.setEncoding("utf8");
    const finish = (error?: Error) => {
      input.off("data", onData);
      input.setRawMode(false);
      input.pause();
      output.write("\n");
      if (error) reject(error);
      else resolve(value);
    };
    const onData = (chunk: string) => {
      for (const char of chunk) {
        if (char === "\r" || char === "\n") return finish();
        if (char === "\u0003") return finish(new Error("Cancelled"));
        if (char === "\u007f" || char === "\b") value = value.slice(0, -1);
        else if (char >= " ") value += char;
      }
    };
    input.on("data", onData);
  });
}
