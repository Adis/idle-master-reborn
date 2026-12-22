import { afterEach, describe, expect, test } from "bun:test";
import { act, cleanup, screen } from "@testing-library/react";
import { logLine, state } from "./fakes.ts";
import { open } from "./render.tsx";

afterEach(cleanup);

const QR_URL = "https://s.team/q/1/2345";

describe("sign in", () => {
  test("signed out: asks the core for a code once, in a main landmark without the nav", () => {
    const { transport } = open(state({ phase: "signed-out", account: null }));
    expect(screen.getByRole("main")).toBeTruthy();
    expect(screen.queryByRole("navigation")).toBeNull();
    expect(
      screen.getByRole("heading", { level: 1, name: "Sign in with the Steam app" }),
    ).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("Getting a code from Steam…");
    expect(transport.commands()).toEqual([{ type: "login" }]);
  });

  test("shows the QR code, then the scan, and Cancel stops it", async () => {
    const { transport, set, user } = open(state({ phase: "signed-out", account: null }));
    set(state({ phase: "signing-in", account: null, signIn: { qrUrl: QR_URL, scanned: false } }));
    expect(screen.getByRole("img", { name: "Sign-in QR code" })).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("Waiting for a scan.");

    set(state({ phase: "signing-in", account: null, signIn: { qrUrl: QR_URL, scanned: true } }));
    expect(screen.getByRole("status").textContent).toBe(
      "Scanned. Approve the sign-in in the Steam app.",
    );

    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(transport.commands()).toEqual([{ type: "login" }, { type: "cancelLogin" }]);
  });

  test("a failed sign-in says why and waits for New code", async () => {
    const { transport, set, user } = open(state({ phase: "signing-in", account: null }));
    act(() =>
      transport.emit({
        type: "log",
        line: logLine("Sign-in failed: The QR code expired.", "error"),
      }),
    );
    set(state({ phase: "signed-out", account: null }));
    expect(screen.getByRole("status").textContent).toBe("Sign-in failed: The QR code expired.");
    expect(screen.queryByRole("img", { name: "Sign-in QR code" })).toBeNull();
    expect(transport.commands()).toEqual([]);
    await user.click(screen.getByRole("button", { name: "New code" }));
    expect(transport.commands()).toEqual([{ type: "login" }]);
  });

  test("a cancelled sign-in offers a new code instead of asking again", () => {
    const { transport, set } = open(state({ phase: "signing-in", account: null }));
    act(() => transport.emit({ type: "log", line: logLine("Sign-in cancelled.", "dim") }));
    set(state({ phase: "signed-out", account: null }));
    expect(screen.getByRole("status").textContent).toBe("Sign-in cancelled.");
    expect(screen.getByRole("button", { name: "New code" })).toBeTruthy();
    expect(transport.commands()).toEqual([]);
  });

  test("once signed in, the app opens", () => {
    const { set } = open(state({ phase: "signing-in", account: null }));
    set(state({ phase: "ready", account: "adis_test" }));
    expect(screen.getByRole("navigation", { name: "Main" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Ready to idle" })).toBeTruthy();
  });
});
