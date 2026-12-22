import { act, render } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ServeState } from "../../../src/serve/protocol.ts";
import { CoreProvider } from "../../src/core/context.tsx";
import { CoreStore } from "../../src/core/store.ts";
import { App } from "../../src/ui/App.tsx";
import { FakeTransport } from "./fakes.ts";

/** Renders the app connected to a fake core that has sent hello and `initial`. */
export function open(initial: ServeState) {
  const transport = new FakeTransport();
  const store = new CoreStore(transport);
  render(
    <CoreProvider store={store}>
      <App />
    </CoreProvider>,
  );
  act(() => {
    transport.connect();
    transport.emit({ type: "hello", version: "1.0.1", protocol: 1 });
    transport.emit({ type: "state", state: initial });
  });
  const set = (next: ServeState) => act(() => transport.emit({ type: "state", state: next }));
  return { transport, store, set, user: userEvent.setup() };
}
