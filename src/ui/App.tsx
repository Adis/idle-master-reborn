import { Box, Text, useApp, useInput, useWindowSize } from "ink";
import qrcode from "qrcode-terminal";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { formatDuration } from "../stats/stats.ts";
import type { AppModel, AppState, Tone } from "./app-model.ts";
import { banner, bannerFits } from "./banner.ts";
import { type CompletionContext, complete, runCommand, suggestions } from "./commands.ts";
import {
  openPicker,
  type PickerItem,
  type PickerState,
  pickerKey,
  visibleItems,
} from "./picker.ts";
import { rowCount, wrapHanging } from "./wrap.ts";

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
  /** Shown in the banner. Without it there is only the one-line title. */
  version?: string;
}

export function App({ model, now = Date.now, version }: AppProps) {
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
  const [picker, setPickerState] = useState<PickerState | null>(null);
  const pickerRef = useRef<PickerState | null>(null);
  const setPicker = (value: PickerState | null) => {
    pickerRef.current = value;
    setPickerState(value);
  };
  const [quitting, setQuitting] = useState<"no" | "stopping" | "done">("no");
  const [busy, setBusy] = useState(false);
  // How many lines the log is scrolled back from the newest; 0 follows new lines.
  const [scroll, setScroll] = useState(0);
  const { rows, columns } = useWindowSize();
  // The countdown ticks every second. The whole frame redraws, so the status box height stays right.
  const [, tick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, []);

  // The terminal draws the sign-in QR code into the log, once per code.
  const qrUrl = state.signIn?.qrUrl;
  useEffect(() => {
    if (qrUrl)
      qrcode.generate(qrUrl, { small: true }, (art) => model.print(["", ...art.split("\n")]));
  }, [qrUrl, model]);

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
      const result = await runCommand(model, line);
      if (result === "quit") setConfirmQuit(true);
      else if (result) setPicker(openPicker(result.pick, model.getState()));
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
    const open = pickerRef.current;
    if (open) {
      const next = pickerKey(open, char, key, logRows - 2);
      if (next === "cancel") {
        setPicker(null);
        model.log(`Closed the ${open.list} without saving.`, "dim");
      } else if ("save" in next) {
        setPicker(null);
        void model
          .saveList(open.list, next.save)
          .catch((error) =>
            model.log(error instanceof Error ? error.message : String(error), "error"),
          );
      } else {
        setPicker(next);
      }
      return;
    }
    if (key.pageUp) return setScroll((n) => Math.min(n + logRows - 1, maxScroll));
    if (key.pageDown) return setScroll((n) => Math.max(0, n - (logRows - 1)));
    if (key.end && input === "") return setScroll(0);
    if (input === "") {
      if (char === "q") return setConfirmQuit(true);
      if (char === "p") return model.togglePause();
      if (char === "s") return model.skip();
      if (char === "v") return void model.toggleVerbose();
      if (!char.startsWith("/")) return;
    }
    if (key.return) return void submit(input);
    if (key.tab) return setInput(complete(input, completionContext(model.getState())));
    if (key.escape) return setInput("");
    if (key.backspace || key.delete) return setInput(input.slice(0, -1));
    if (char && !key.ctrl && !key.meta) setInput(input + char);
  });

  const matches = suggestions(input, completionContext(state)).slice(0, 8);
  const status = statusLines(state, now(), columns - 4);
  const hints = keyHints(state.verbose);
  const prompt = promptText({ quitting, confirmQuit, picker, input, busy, matches, hints });
  // Everything below the log wraps, so measure it: status box (borders and padding) and prompt.
  const statusRows = 2 + status.headline.length + status.details.length;
  const promptRows = prompt.reduce(
    (sum, line) =>
      sum + (line === hints ? wrapHanging(line, columns).length : rowCount(line, columns)),
    0,
  );
  // The banner stays at the top when the window has room for it.
  const header = version !== undefined && bannerFits(columns, rows) ? banner(version) : null;
  // Banner or title, the log, then status and prompt.
  const logRows = Math.max(1, rows - (header?.length ?? 1) - statusRows - promptRows);
  // Log lines wrap too; scrolling counts screen rows, so the newest row stays at the bottom.
  const logView = useMemo(
    () =>
      state.log.flatMap((line) =>
        line.verboseOnly && !state.verbose
          ? []
          : wrapHanging((state.verbose && line.verbose) || line.text, columns).map((text, i) => ({
              key: `${line.id}.${i}`,
              text,
              tone: line.tone,
            })),
      ),
    [state.log, state.verbose, columns],
  );
  const maxScroll = Math.max(0, logView.length - logRows);
  const offset = Math.min(scroll, maxScroll);
  const shown = logView.slice(
    Math.max(0, logView.length - logRows - offset),
    logView.length - offset,
  );

  return (
    <Box flexDirection="column" width={columns} height={rows}>
      {header ? (
        <Header lines={header} scrolled={offset} />
      ) : (
        <Text color="gray" wrap="truncate-end">
          Idle Master{offset > 0 ? `  ·  ${scrolledNote(offset)}` : ""}
        </Text>
      )}
      {picker ? (
        <PickerView picker={picker} rows={logRows} />
      ) : (
        <Box flexDirection="column" height={logRows} overflow="hidden">
          {shown.map((row) => (
            <LogRow key={row.key} text={row.text} tone={row.tone} />
          ))}
        </Box>
      )}
      <StatusBox headline={status.headline} details={status.details} color={status.color} />
      {quitting === "done" ? null : quitting === "stopping" ? (
        <Text color="gray">Stopping and telling Steam…</Text>
      ) : confirmQuit ? (
        <Text>
          <Text color="yellow">{QUIT_PROMPT[0]}</Text> Idling stops and Steam is told you stopped.{" "}
          <Text bold>y</Text> or <Text bold>q</Text> to quit, <Text bold>n</Text> to stay
        </Text>
      ) : picker ? (
        <Text>
          <Text color="cyan">{"filter: "}</Text>
          {picker.filter}
          <Text inverse> </Text>
        </Text>
      ) : (
        <Box flexDirection="column">
          <Text>
            <Text color="cyan">{"> "}</Text>
            {input}
            <Text inverse> </Text>
            {busy ? <Text color="gray">{BUSY}</Text> : null}
          </Text>
          {matches.length > 0
            ? matches.map((m) => (
                <Text key={m} color="gray">
                  {"  "}
                  {m}
                </Text>
              ))
            : wrapHanging(hints, columns).map((row) => (
                <Text key={row} color="gray" wrap="truncate-end">
                  {row}
                </Text>
              ))}
        </Box>
      )}
    </Box>
  );
}

function scrolledNote(offset: number): string {
  return `scrolled back ${offset} line${offset === 1 ? "" : "s"}, End returns`;
}

/** The banner; while the log is scrolled back, the note replaces the tagline. */
function Header({ lines, scrolled }: { lines: string[]; scrolled: number }) {
  const art = lines.slice(0, -1);
  return (
    <Box flexDirection="column">
      {art.map((line) => (
        <Text key={line} color="cyan" wrap="truncate-end">
          {line}
        </Text>
      ))}
      {scrolled > 0 ? (
        <Text color="gray" wrap="truncate-end">
          {scrolledNote(scrolled)}
        </Text>
      ) : (
        <Text color="cyan" wrap="truncate-end">
          {lines.at(-1)}
        </Text>
      )}
    </Box>
  );
}

const QUIT_PROMPT = [
  "Quit?",
  " Idling stops and Steam is told you stopped. y or q to quit, n to stay",
];
const BUSY = " working…";
function keyHints(verbose: boolean): string {
  const v = verbose ? "v verbose (on)" : "v verbose";
  return `  p pause · s skip · ${v} · q quit · / commands · PgUp/PgDn scroll`;
}

/** The plain text of the lines under the status box, to measure how many rows they wrap to. */
function promptText(view: {
  quitting: "no" | "stopping" | "done";
  confirmQuit: boolean;
  picker: PickerState | null;
  input: string;
  busy: boolean;
  matches: string[];
  hints: string;
}): string[] {
  if (view.quitting === "done") return [];
  if (view.quitting === "stopping") return ["Stopping and telling Steam…"];
  if (view.confirmQuit) return [QUIT_PROMPT.join("")];
  if (view.picker) return [`filter: ${view.picker.filter} `];
  const inputLine = `> ${view.input} ${view.busy ? BUSY : ""}`;
  return [
    inputLine,
    ...(view.matches.length > 0 ? view.matches.map((m) => `  ${m}`) : [view.hints]),
  ];
}

function completionContext(state: AppState): CompletionContext {
  return {
    games: state.knownGames,
    blacklist: state.settings.blacklist,
    whitelist: state.settings.whitelist,
  };
}

const PICKER_TITLE = {
  blacklist: "Blacklist: games never idled",
  whitelist: "Whitelist: games idled in whitelist mode",
} as const;

/** The list picker, in place of the log. */
function PickerView({ picker, rows }: { picker: PickerState; rows: number }) {
  const visible = visibleItems(picker);
  const listRows = Math.max(1, rows - 2);
  const cursor = Math.min(picker.cursor, Math.max(0, visible.length - 1));
  const first = Math.max(0, Math.min(cursor - Math.floor(listRows / 2), visible.length - listRows));
  const page = visible.slice(first, first + listRows);
  const nameWidth = Math.min(40, Math.max(4, ...visible.map((i) => i.name.length)));
  return (
    <Box flexDirection="column" height={rows} overflow="hidden">
      <Text wrap="truncate-end">
        <Text bold>{PICKER_TITLE[picker.list]}</Text>
        <Text color="gray">
          {"  ·  "}
          {picker.chosen.size} chosen · ↑↓ move · Space toggle · type to filter
          {picker.list === "whitelist" ? " or give an app ID" : ""} · Enter save · Esc cancel
        </Text>
      </Text>
      {visible.length === 0 ? (
        <Text color="gray">
          {picker.items.length === 0
            ? "No games known yet. They show up after the first scan; you can type an app ID."
            : "Nothing matches the filter."}
        </Text>
      ) : (
        page.map((item, i) => (
          <PickerRow
            key={item.appId}
            item={item}
            chosen={picker.chosen.has(item.appId)}
            current={first + i === cursor}
            nameWidth={nameWidth}
          />
        ))
      )}
    </Box>
  );
}

function PickerRow(props: {
  item: PickerItem;
  chosen: boolean;
  current: boolean;
  nameWidth: number;
}) {
  const { item, chosen, current, nameWidth } = props;
  const name = item.name.length > nameWidth ? `${item.name.slice(0, nameWidth - 1)}…` : item.name;
  const details = [
    String(item.appId).padStart(7),
    item.cardsRemaining === null ? "" : `${item.cardsRemaining} drops left`.padStart(14),
    item.hoursPlayed === null ? "" : `${item.hoursPlayed.toFixed(1)} h`.padStart(9),
  ].join("  ");
  const box = item.locked ? "[-]" : chosen ? "[x]" : "[ ]";
  return (
    <Text wrap="truncate-end" inverse={current} {...(item.locked ? { color: "gray" } : {})}>
      {current ? "› " : "  "}
      {box} {name.padEnd(nameWidth)} {details}
      {item.locked ? `  ${item.locked}, skipped already` : ""}
    </Text>
  );
}

/** One screen row of the log, already wrapped to the window. */
function LogRow({ text, tone }: { text: string; tone: Tone }) {
  const color = TONE_COLOR[tone];
  return color ? (
    <Text color={color} wrap="truncate-end">
      {text}
    </Text>
  ) : (
    <Text wrap="truncate-end">{text}</Text>
  );
}

/** The live box: what is idling, the countdown, and progress, wrapped to the box. */
function StatusBox(props: { headline: string[]; details: string[]; color: string }) {
  const { headline, details, color } = props;
  return (
    <Box borderStyle="round" borderColor={color} flexDirection="column" paddingX={1}>
      {headline.map((row, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: rows of one wrapped line
        <Text key={i} wrap="truncate-end">
          {i === 0 ? <Text color={color}>{row.slice(0, 2)}</Text> : null}
          {i === 0 ? row.slice(2) : row}
        </Text>
      ))}
      {details.map((row, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: rows of one wrapped line
        <Text key={`d${i}`} color="gray" wrap="truncate-end">
          {row}
        </Text>
      ))}
    </Box>
  );
}

/** What the status box says. */
function statusLines(
  state: AppState,
  now: number,
  width: number,
): { headline: string[]; details: string[]; color: string } {
  const { headline, color } = headlineFor(state, now);
  const progress = [
    state.dropsLeft !== null && state.lastScan
      ? `${state.dropsLeft} drop${state.dropsLeft === 1 ? "" : "s"} left in ${state.lastScan.length} game${state.lastScan.length === 1 ? "" : "s"}`
      : null,
    `this run: ${state.run.cardsDropped} card${state.run.cardsDropped === 1 ? "" : "s"}, ${formatDuration(state.run.idledMs)}`,
  ]
    .filter(Boolean)
    .join(" · ");
  const details = `${state.account ? `${state.account} · ` : ""}mode ${state.settings.mode} · ${progress}`;
  return {
    headline: wrapHanging(`● ${headline}`, width),
    details: wrapHanging(details, width, 0),
    color,
  };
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
