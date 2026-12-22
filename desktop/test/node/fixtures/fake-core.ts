// Speaks a little of the serve --stdio protocol, for the bridge tests.
const write = (event: unknown) => process.stdout.write(`${JSON.stringify(event)}\n`);
write({ type: "hello", version: "0.0.0", protocol: 1 });
write({ type: "state", state: { phase: "ready" } });
let buffer = "";
for await (const chunk of process.stdin) {
  buffer += new TextDecoder().decode(chunk);
  let end = buffer.indexOf("\n");
  while (end >= 0) {
    const request = JSON.parse(buffer.slice(0, end));
    buffer = buffer.slice(end + 1);
    write({ type: "result", id: request.id, ok: true });
    end = buffer.indexOf("\n");
  }
}
write({ type: "bye" });

export {};
