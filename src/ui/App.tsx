import { Box, Text, useApp, useInput, useWindowSize } from "ink";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { formatDuration } from "../stats/stats.ts";
import type { AppModel, AppState, LogLine, Tone } from "./app-model.ts";
import { complete, runCommand, suggestions } from "./commands.ts";

const TONE_COLOR: Record<Tone, string | undefined> = {
  normal: undefined,
  good: "green",
  warn: "yellow",
  error: "red",
  dim: "gray",
  accent: "cyan",
};

export interface AppProps {
  model: AppModel;
  /** Current time, for the countdown. */
  now?: () => number;
}

export function App({ model, now = Date.now }: AppProps) {
  const state = useSyncExternalStore(model.subscribe, model.getState);
  const { exit } = useApp();
  // Keys can arrive faster than React renders, so the handler reads refs, not state.
  const [input, setInputState] = useState("");
  const inputRef = useRef("");
  const setInput = (value: string) => {
    inputRef.current = value;
    setInputState(value);
  };
  const [confirmQuit, setConfirmState] = useState(false);
  const confirmRef = useRef(false);
  const setConfirmQuit = (value: boolean) => {
    confirmRef.current = value;
    setConfirmState(value);
  };
  const [quitting, setQuitting] = useState<"no" | "stopping" | "done">("no");
  const [busy, setBusy] = useState(false);
  // How many lines the log is scrolled back from the newest; 0 follows new lines.
  const [scroll, setScroll] = useState(0);
  const { rows, columns } = useWindowSize();

  const quittingRef = useRef(false);
  const quit = async () => {
    quittingRef.current = true;
    setQuitting("stopping");
    if (await model.quit()) model.log("Signed off. Steam no longer shows you in game.", "dim");
    setQuitting("done");
    // Let the last frame render before Ink stops.
    setTimeout(exit, 0);
  };

  const submit = async (line: string) => {
    setInput("");
    setBusy(true);
    try {
      if ((await runCommand(model, line)) === "quit") setConfirmQuit(true);
    } catch (error) {
      model.log(error instanceof Error ? error.message : String(error), "error");
    } finally {
      setBusy(false);
    }
  };

  useInput((char, key) => {
    const input = inputRef.current;
    if (quittingRef.current) return;
    if (confirmRef.current) {
      // q confirms too, so qq quits quickly.
      if (char === "y" || char === "Y" || char === "q" || char === "Q") void quit();
      else if (char === "n" || char === "N" || key.escape) setConfirmQuit(false);
      return;
    }
    if (key.ctrl && char === "c") {
      setConfirmQuit(true);
      return;
    }
    if (key.pageUp) return setScroll((n) => Math.min(n + logRows - 1, maxScroll));
    if (key.pageDown) return setScroll((n) => Math.max(0, n - (logRows - 1)));
    if (key.end && input === "") return setScroll(0);
    if (input === "") {
      if (char === "q") return setConfirmQuit(true);
      if (char === "p") return model.togglePause();
      if (char === "s") return model.skip();
      if (!char.startsWith("/")) return;
    }
    if (key.return) return void submit(input);
    if (key.tab) return setInput(complete(input));
    if (key.escape) return setInput("");
    if (key.backspace || key.delete) return setInput(input.slice(0, -1));
    if (char && !key.ctrl && !key.meta) setInput(input + char);
  });

  const matches = suggestions(input);
  const helpLines = confirmQuit || quitting !== "no" ? 0 : Math.max(1, Math.min(matches.length, 8));
  // Title, status box (4), input line, help or suggestions.
  const logRows = Math.max(1, rows - 1 - 4 - 1 - helpLines);
  const maxScroll = Math.max(0, state.log.length - logRows);
  const offset = Math.min(scroll, maxScroll);
  const shown = state.log.slice(
    Math.max(0, state.log.length - logRows - offset),
    state.log.length - offset,
  );

  return (
    <Box flexDirection="column" width={columns} height={rows}>
      <Text color="gray" wrap="truncate-end">
        Idle Master{offset > 0 ? `  ·  scrolled back ${offset} lines, End returns` : ""}
      </Text>
      <Box flexDirection="column" height={logRows} overflow="hidden">
        {shown.map((line) => (
          <LogRow key={line.id} line={line} />
        ))}
      </Box>
      <StatusBox state={state} now={now} />
      {quitting === "done" ? null : quitting === "stopping" ? (
        <Text color="gray">Stopping and telling Steam…</Text>
      ) : confirmQuit ? (
        <Text>
          <Text color="yellow">Quit?</Text> Idling stops and Steam is told you stopped.{" "}
          <Text bold>y</Text> or <Text bold>q</Text> to quit, <Text bold>n</Text> to stay
        </Text>
      ) : (
        <Box flexDirection="column">
          <Text wrap="truncate-end">
            <Text color="cyan">{"> "}</Text>
            {input}
            <Text inverse> </Text>
            {busy ? <Text color="gray"> working…</Text> : null}
          </Text>
          {matches.length > 0 ? (
            matches.slice(0, 8).map((m) => (
              <Text key={m} color="gray" wrap="truncate-end">
                {"  "}
                {m}
              </Text>
            ))
          ) : (
            <Text color="gray" wrap="truncate-end">
              {"  "}p pause · s skip · q quit · / commands · PgUp/PgDn scroll
            </Text>
          )}
        </Box>
      )}
    </Box>
  );
}

function LogRow({ line }: { line: LogLine }) {
  const color = TONE_COLOR[line.tone];
  return color ? (
    <Text color={color} wrap="truncate-end">
      {line.text}
    </Text>
  ) : (
    <Text wrap="truncate-end">{line.text}</Text>
  );
}

/** The live box: what is idling, the countdown, and progress. */
export function StatusBox({ state, now }: { state: AppState; now: () => number }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, []);

  const { headline, color } = headlineFor(state, now());
  const progress = [
    state.dropsLeft !== null && state.lastScan
      ? `${state.dropsLeft} drop${state.dropsLeft === 1 ? "" : "s"} left in ${state.lastScan.length} game${state.lastScan.length === 1 ? "" : "s"}`
      : null,
    `this run: ${state.run.cardsDropped} card${state.run.cardsDropped === 1 ? "" : "s"}, ${formatDuration(state.run.idledMs)}`,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <Box borderStyle="round" borderColor={color} flexDirection="column" paddingX={1}>
      <Text>
        <Text color={color}>● </Text>
        {headline}
      </Text>
      <Text color="gray">
        {state.account ? `${state.account} · ` : ""}mode {state.settings.mode} · {progress}
      </Text>
    </Box>
  );
}

function headlineFor(state: AppState, now: number): { headline: string; color: string } {
  switch (state.phase) {
    case "starting":
      return { headline: "Starting…", color: "gray" };
    case "connecting":
      return { headline: "Connecting to Steam…", color: "gray" };
    case "ready":
      return { headline: "Ready. Type /start to begin idling.", color: "cyan" };
    case "signed-out":
      return { headline: "Not signed in. Type /login.", color: "yellow" };
    case "signing-in":
      return { headline: "Waiting for the Steam mobile app…", color: "cyan" };
    case "scanning":
      return { headline: "Reading badge pages…", color: "cyan" };
    case "paused":
      return { headline: "Paused. Press p to resume.", color: "yellow" };
    case "busy-elsewhere":
      return {
        headline: "Waiting: the account is playing on another device.",
        color: "yellow",
      };
    case "done":
      return { headline: "All card drops collected.", color: "green" };
    case "stopped":
      return { headline: "Stopped. Type /start to idle again.", color: "gray" };
    case "error":
      return { headline: "Something went wrong. See above, then /start.", color: "red" };
    case "idling": {
      const idling = state.idling;
      if (!idling) return { headline: "Idling…", color: "green" };
      const what =
        idling.how === "solo"
          ? `Idling ${idling.games[0]?.name ?? "a game"}`
          : idling.how === "whitelist"
            ? `Idling ${idling.games.length} whitelisted app${idling.games.length === 1 ? "" : "s"}`
            : `Idling ${idling.games.length} games together`;
      const next =
        idling.nextCheckAt === null ? "" : ` · next check ${countdown(idling.nextCheckAt - now)}`;
      return { headline: `${what}${next}`, color: "green" };
    }
  }
}

/** "4:05" */
export function countdown(ms: number): string {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}
