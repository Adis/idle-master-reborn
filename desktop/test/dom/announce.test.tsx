import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { act, cleanup, screen } from "@testing-library/react";
import { mirrorLiveRegions } from "../../src/core/announce.ts";
import { HOLLOW, idlingState, logLine, state } from "./fakes.ts";
import { open } from "./render.tsx";

let said: string[] = [];
let stop = () => {};
const focused = spyOn(document, "hasFocus");

beforeEach(() => {
  window.location.hash = "";
  focused.mockReturnValue(true);
  said = [];
  stop = mirrorLiveRegions(document.body, (text) => said.push(text));
});
afterEach(() => {
  stop();
  cleanup();
});

/** Longer than the wait before a message is said. */
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 250)));

test("says new activity once, and not the lines already there", async () => {
  const { transport } = open(idlingState());
  act(() => transport.emit({ type: "log", line: logLine("Idling 2 games") }));
  await settle();
  said = [];
  act(() => transport.emit({ type: "log", line: logLine("Card dropped in Hollow Lantern") }));
  await settle();
  expect(said).toHaveLength(1);
  expect(said[0]).toContain("Card dropped in Hollow Lantern");
});

test("says a toast with its action, and a banner that appears", async () => {
  const { transport, set } = open(idlingState());
  await settle();
  said = [];
  act(() => transport.emit({ type: "error", error: "Steam did not answer." }));
  await settle();
  expect(said).toEqual(["Steam did not answer."]);
  said = [];
  set(idlingState({ phase: "busy-elsewhere" }));
  await settle();
  expect(said.join()).toContain("Steam is in use on another device.");
});

test("says each step of the sign-in", async () => {
  const { set } = open(state({ phase: "signing-in", account: null }));
  const signIn = { qrUrl: "https://s.team/q/1/2", scanned: false };
  await settle();
  said = [];
  set(state({ phase: "signing-in", account: null, signIn }));
  await settle();
  set(state({ phase: "signing-in", account: null, signIn: { ...signIn, scanned: true } }));
  await settle();
  expect(said).toEqual(["Waiting for a scan.", "Scanned. Approve the sign-in in the Steam app."]);
});

test("says nothing for changes outside live regions, or while the window isn't focused", async () => {
  const { transport, set } = open(idlingState());
  await settle();
  said = [];
  set(idlingState({ dropsLeft: 9, idling: { how: "solo", games: [HOLLOW], nextCheckAt: null } }));
  await settle();
  expect(screen.getByText("Idling alone")).toBeTruthy();
  expect(said).toEqual([]);
  focused.mockReturnValue(false);
  act(() => transport.emit({ type: "log", line: logLine("Card dropped") }));
  await settle();
  expect(said).toEqual([]);
});
