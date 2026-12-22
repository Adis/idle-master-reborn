import { afterEach, beforeEach, expect, test } from "bun:test";
import { act, cleanup, screen, waitFor } from "@testing-library/react";
import { HARBOR, HOLLOW, idlingState, STARFALL, state } from "./fakes.ts";
import { open } from "./render.tsx";

beforeEach(async () => {
  window.location.hash = "";
  // A change of screen left by another test would move the focus late.
  await new Promise((resolve) => setTimeout(resolve, 50));
});
afterEach(cleanup);

// Compares booleans: a failed comparison of elements prints the whole window.
const focusOn = (role: string, name: string) =>
  waitFor(() => expect(document.activeElement === screen.getByRole(role, { name })).toBe(true));

test("focus follows Start idling to the card, then to the screen", async () => {
  const { set, user } = open(state());
  screen.getByRole("button", { name: /Start idling/ }).focus();
  await user.keyboard("{Enter}");
  set(state({ phase: "scanning" }));
  await focusOn("region", "Reading your badges");
  set(idlingState());
  await focusOn("main", "Now idling");
});

test("blacklisting a game leaves focus on the games still idling", async () => {
  const { set, user } = open(idlingState());
  screen.getByRole("button", { name: "More actions for Hollow Lantern" }).focus();
  await user.keyboard("{Enter}{ArrowDown}{Enter}");
  set(
    idlingState({
      settings: { ...idlingState().settings, blacklist: [HOLLOW.appId] },
      idling: { how: "together", games: [STARFALL], nextCheckAt: null },
    }),
  );
  await focusOn("region", "Idling together");
  // Undo goes away with its toast.
  screen.getByRole("button", { name: "Undo" }).focus();
  await user.keyboard("{Enter}");
  await focusOn("main", "Now idling");
});

test("removing a game leaves focus on its list", async () => {
  window.location.hash = "#lists";
  const listed = (blacklist: number[]) =>
    state({ knownGames: [HARBOR], settings: { ...state().settings, blacklist } });
  const { set, user } = open(listed([HARBOR.appId]));
  // Going to #lists focuses the screen first.
  await focusOn("main", "Lists");
  screen.getByRole("button", { name: "Remove Paper Harbor from the blacklist" }).focus();
  await user.keyboard("{Enter}");
  set(listed([]));
  await focusOn("region", "Blacklist");
});

test("signing in and out moves focus to the new page", async () => {
  const signIn = { qrUrl: "https://s.team/q/1/2", scanned: false };
  const { set } = open(state({ phase: "signing-in", account: null, signIn }));
  screen.getByRole("button", { name: "Cancel" }).focus();
  set(state());
  await focusOn("main", "Now idling");
  set(state({ phase: "signing-in", account: null, signIn }));
  await focusOn("main", "Sign in with the Steam app");
});

test("focus the user left on purpose stays gone", async () => {
  const { set } = open(state());
  const start = screen.getByRole("button", { name: /Start idling/ });
  start.focus();
  start.blur();
  await act(() => Promise.resolve());
  set(idlingState());
  await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
  expect(document.activeElement === document.body).toBe(true);
});
