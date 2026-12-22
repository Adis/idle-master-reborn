import { act, render } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ServeState } from "../../../src/serve/protocol.ts";
import { CoreProvider } from "../../src/core/context.tsx";
import { type Shell, ShellProvider } from "../../src/core/shell.tsx";
import { CoreStore } from "../../src/core/store.ts";
import { App } from "../../src/ui/App.tsx";
import { FakeTransport } from "./fakes.ts";

/** Renders the app connected to a fake core that has sent hello and `initial`, in a
 * browser (no shell) unless a fake desktop shell is given. */
export function open(initial: ServeState, { shell = null }: { shell?: Shell | null } = {}) {
  const transport = new FakeTransport();
  const store = new CoreStore(transport);
  render(
    <ShellProvider shell={shell}>
      <CoreProvider store={store}>
        <App />
      </CoreProvider>
    </ShellProvider>,
  );
  act(() => {
    transport.connect();
    transport.emit({ type: "hello", version: "1.0.1", protocol: 1 });
    transport.emit({ type: "state", state: initial });
  });
  const set = (next: ServeState) => act(() => transport.emit({ type: "state", state: next }));
  return { transport, store, set, user: userEvent.setup() };
}
