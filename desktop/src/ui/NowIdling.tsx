import { type ReactNode, useEffect, useState } from "react";
import type { ServeState } from "../../../src/serve/protocol.ts";
import type { BadgeGame } from "../../../src/steam/community/badges.ts";
import type { LogLine } from "../../../src/ui/app-model.ts";
import { useCore, useCoreStore } from "../core/context.tsx";
import {
  countdown,
  duration,
  headerImage,
  hours,
  plural,
  splitStamp,
  storePage,
} from "./format.ts";
import { Icon, type IconName } from "./icons.tsx";
import { MenuButton } from "./Menu.tsx";

/** Games under this many hours idle together (Idle Master's default mode). */
const TOGETHER_UNTIL_HOURS = 2;
const ACTIVITY_LINES = 8;

export function NowIdling() {
  const { state, log } = useCore();
  if (!state) return null;
  const running =
    state.idling !== null && ["idling", "paused", "busy-elsewhere"].includes(state.phase);
  return (
    <>
      {running ? <IdlingHeader state={state} /> : <StateCard state={state} log={log} />}
      {state.phase === "busy-elsewhere" && running && (
        <div className="banner" role="status">
          <Icon name="pause" />
          Steam is in use on another device. Idling picks up on its own when it closes.
        </div>
      )}
      {(running || state.run.idledMs > 0 || state.run.cardsDropped > 0) && (
        <RunPanel state={state} />
      )}
      {running && state.idling && <IdlingGames state={state} />}
      <Activity log={log} />
    </>
  );
}

/** A key hint. Hidden from screen readers; the button's aria-keyshortcuts says it. */
function Shortcut({ k }: { k: string }) {
  return (
    // biome-ignore lint/a11y/noAriaHiddenOnFocusable: kbd is not focusable
    <kbd aria-hidden="true">{k === " " ? "Space" : k}</kbd>
  );
}

function Button({
  label,
  icon,
  primary,
  shortcut,
  onClick,
}: {
  label: string;
  icon: IconName;
  primary?: boolean;
  /** "Space" or a letter. Shown as a hint, announced through aria-keyshortcuts. */
  shortcut?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={primary ? "btn btn-primary" : "btn"}
      aria-keyshortcuts={shortcut}
      onClick={onClick}
    >
      <Icon name={icon} size={17} />
      {label}
      {shortcut && <Shortcut k={shortcut === "Space" ? " " : shortcut} />}
    </button>
  );
}

/** Space and letter shortcuts, ignored while typing or in a menu. */
function useShortcuts(keys: Record<string, () => void>) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      const key = event.key === " " ? "Space" : event.key.toUpperCase();
      if (target?.closest("input,textarea,select,[role=menu]")) return;
      // Space already presses a focused button or link.
      if (key === "Space" && target?.closest("button,a,summary")) return;
      const action = keys[key];
      if (action) {
        event.preventDefault();
        action();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [keys]);
}

function IdlingHeader({ state }: { state: ServeState }) {
  const store = useCoreStore();
  const idling = state.idling;
  const paused = state.phase === "paused";
  const keys = {
    Space: () => store.send({ type: paused ? "resume" : "pause" }),
    N: () => store.send({ type: "skip" }),
  };
  useShortcuts(keys);
  if (!idling) return null;
  const n = idling.games.length;
  const first = idling.games[0];
  const sub = paused
    ? "Steam shows you as not playing until you resume."
    : idling.how === "together"
      ? `${plural(n, "game")} idle together until each reaches ${TOGETHER_UNTIL_HOURS} hours, then one at a time.`
      : idling.how === "solo"
        ? `${first?.name ?? "One game"} idles alone until its cards have dropped.`
        : `${plural(n, "game")} from your whitelist.`;
  return (
    <>
      <div className="page-head">
        <div>
          <h1 className="page-title">{paused ? "Paused" : "Now idling"}</h1>
          <p className="page-sub">{sub}</p>
        </div>
        <div className="actions">
          {paused ? (
            <Button label="Resume" icon="play" primary shortcut="Space" onClick={keys.Space} />
          ) : (
            <Button label="Pause" icon="pause" primary shortcut="Space" onClick={keys.Space} />
          )}
          {!paused && (
            <Button
              label={idling.how === "together" ? "Next batch" : "Next game"}
              icon="next"
              shortcut="N"
              onClick={keys.N}
            />
          )}
          <Button label="Stop" icon="stop" onClick={() => store.send({ type: "stop" })} />
        </div>
      </div>
      {idling.how === "together" && (
        <details className="why" style={{ marginTop: -10 }}>
          <summary>
            <Icon name="help" size={16} />
            Why {TOGETHER_UNTIL_HOURS} hours?
          </summary>
          <p>
            Steam rarely drops cards before a game has about {TOGETHER_UNTIL_HOURS} hours on record.
            Idling short games together gets them there at once; after that, a game alone drops
            cards faster.
          </p>
        </details>
      )}
    </>
  );
}

interface StateView {
  pill: string;
  pillKind: "" | "good" | "warn" | "bad" | "blue";
  icon: IconName;
  iconColor: string;
  title: string;
  body: string;
  primary?: { label: string; icon: IconName; command: "start" | "stop"; shortcut?: string };
  done?: boolean;
}

function stateView(state: ServeState, log: LogLine[]): StateView {
  const left = state.dropsLeft;
  const games = state.lastScan?.length ?? 0;
  const toCollect =
    left !== null && left > 0
      ? `${plural(left, "card")} to collect across ${plural(games, "game")}. `
      : "";
  const start = {
    label: "Start idling",
    icon: "play" as const,
    command: "start" as const,
    shortcut: "Space",
  };
  switch (state.phase) {
    case "starting":
    case "connecting":
      return {
        pill: "Connecting",
        pillKind: "blue",
        icon: "wifi",
        iconColor: "var(--blue)",
        title: "Connecting to Steam",
        body: "Signing in with your saved session.",
      };
    case "scanning":
      return {
        pill: "Scanning",
        pillKind: "blue",
        icon: "refresh",
        iconColor: "var(--blue)",
        title: "Reading your badges",
        body: "Finding games with card drops left.",
      };
    case "signing-in":
      return {
        pill: "Signing in",
        pillKind: "blue",
        icon: "key",
        iconColor: "var(--blue)",
        title: "Waiting for the Steam app",
        body: "Approve the sign-in on your phone.",
      };
    case "signed-out":
      return {
        pill: "Signed out",
        pillKind: "bad",
        icon: "key",
        iconColor: "var(--red)",
        title: "Not signed in",
        body: "Sign in once with the Steam mobile app. Until the sign-in screen is here, run idle-master login in a terminal, then start idling.",
      };
    case "done":
      return {
        pill: "Run complete",
        pillKind: "warn",
        icon: "trophy",
        iconColor: "var(--orange)",
        title:
          state.run.cardsDropped > 0
            ? `All ${plural(state.run.cardsDropped, "card")} collected`
            : "Nothing to idle",
        body:
          state.run.cardsDropped > 0
            ? "Every game with drops is done."
            : "No game in your library has cards left to drop. Games you buy later show up on the next scan.",
        primary: { label: "Check again", icon: "refresh", command: "start" },
        done: true,
      };
    case "error": {
      const last = [...log].reverse().find((line) => line.tone === "error");
      return {
        pill: "Stopped",
        pillKind: "bad",
        icon: "warn",
        iconColor: "var(--red)",
        title: "Idling stopped",
        body: last ? splitStamp(last.text).message : "Something went wrong.",
        primary: { label: "Try again", icon: "refresh", command: "start" },
      };
    }
    case "stopped":
      return {
        pill: "Not idling",
        pillKind: "",
        icon: "play",
        iconColor: "var(--blue)",
        title: "Stopped",
        body: `${toCollect}Start again whenever you like.`,
        primary: start,
      };
    default:
      return {
        pill: "Not idling",
        pillKind: "",
        icon: "play",
        iconColor: "var(--blue)",
        title: "Ready to idle",
        body: `${toCollect}Nothing is running yet.`,
        primary: start,
      };
  }
}

function StateCard({ state, log }: { state: ServeState; log: LogLine[] }) {
  const store = useCoreStore();
  const view = stateView(state, log);
  const primary = view.primary;
  const keys = primary?.shortcut ? { Space: () => store.send({ type: primary.command }) } : {};
  useShortcuts(keys);
  return (
    <section
      className={view.done ? "panel state state-done" : "panel state"}
      aria-labelledby="state-title"
    >
      <span
        className={view.pillKind ? `pill pill-${view.pillKind}` : "pill"}
        style={{ alignSelf: "flex-start" }}
      >
        {view.pill}
      </span>
      <div className="state-head">
        <span className="state-icon">
          <Icon name={view.icon} size={20} color={view.iconColor} />
        </span>
        <h1 id="state-title" className="state-title">
          {view.title}
        </h1>
      </div>
      <p>{view.body}</p>
      {primary && (
        <div className="actions">
          <Button
            label={primary.label}
            icon={primary.icon}
            primary
            {...(primary.shortcut ? { shortcut: primary.shortcut } : {})}
            onClick={() => store.send({ type: primary.command })}
          />
        </div>
      )}
    </section>
  );
}

function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active]);
  return now;
}

function RunPanel({ state }: { state: ServeState }) {
  const next = state.phase === "idling" ? (state.idling?.nextCheckAt ?? null) : null;
  const now = useNow(next !== null);
  const left = state.dropsLeft;
  const games = state.lastScan?.filter((g) => g.cardsRemaining > 0).length ?? 0;
  return (
    // Not a live region: the countdown ticks every second.
    <section aria-label="This run" className="panel run">
      <div style={{ flex: "1 1 260px", minWidth: 0 }}>
        <div className="run-count">{plural(state.run.cardsDropped, "card")}</div>
        <div style={{ marginTop: 6 }}>
          collected this run
          {left !== null && left > 0
            ? `, ${left} still to drop across ${plural(games, "game")}`
            : ""}
        </div>
        <div className="run-meta">
          {next !== null && (
            <span>
              <Icon name="clock" size={16} />
              Next drop check {countdown(next - now)}
            </span>
          )}
          <span>{duration(state.run.idledMs)} idled</span>
          <a href="#stats" style={{ fontWeight: 600, minHeight: 32 }}>
            All-time stats
          </a>
        </div>
      </div>
    </section>
  );
}

function GameArt({ appId, className }: { appId: number; className: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <div className={className} aria-hidden="true" />;
  return (
    <img
      className={className}
      src={headerImage(appId)}
      alt=""
      loading="lazy"
      onError={() => setFailed(true)}
    />
  );
}

function GameCard({ game, together }: { game: BadgeGame; together: boolean }) {
  const store = useCoreStore();
  const { state } = useCore();
  const pct = Math.min(100, Math.round((game.hoursPlayed / TOGETHER_UNTIL_HOURS) * 100));
  const blacklist = state?.settings.blacklist ?? [];
  return (
    <article className="game">
      <GameArt appId={game.appId} className="game-art" />
      <div className="game-body">
        <div className="row">
          <h3 className="game-name" title={game.name}>
            {game.name}
          </h3>
          <MenuButton
            label={`More actions for ${game.name}`}
            separatorBefore={1}
            items={[
              { label: "Open store page", icon: "ext", href: storePage(game.appId) },
              {
                label: "Blacklist this game",
                icon: "block",
                danger: true,
                onSelect: () =>
                  store.send({
                    type: "setList",
                    list: "blacklist",
                    appIds: [...new Set([...blacklist, game.appId])],
                  }),
              },
            ]}
          >
            <Icon name="more" />
          </MenuButton>
        </div>
        <div className="row" style={{ justifyContent: "space-between" }}>
          <span className="hours">{hours(game.hoursPlayed)} played</span>
          <span className="left">{game.cardsRemaining} left</span>
        </div>
        {together && (
          <div className="row hours">
            <span className="bar" aria-hidden="true">
              <span style={{ width: `${pct}%` }} />
            </span>
            <span style={{ whiteSpace: "nowrap" }}>together until {TOGETHER_UNTIL_HOURS} h</span>
          </div>
        )}
      </div>
    </article>
  );
}

function IdlingGames({ state }: { state: ServeState }) {
  const idling = state.idling;
  if (!idling) return null;
  const ids = new Set(idling.games.map((g) => g.appId));
  const upNext = (state.lastScan ?? [])
    .filter((g) => !ids.has(g.appId) && g.cardsRemaining > 0)
    .slice(0, 4);
  const title =
    idling.how === "together"
      ? "Idling together"
      : idling.how === "solo"
        ? "Idling alone"
        : "Idling";
  return (
    <div className="split">
      <section style={{ flex: "3 1 520px", minWidth: 0 }} aria-labelledby="idling-title">
        <h2 id="idling-title" className="section-title">
          {title}
        </h2>
        <div className="game-grid">
          {idling.games.map((game) => (
            <GameCard key={game.appId} game={game} together={idling.how === "together"} />
          ))}
        </div>
      </section>
      {upNext.length > 0 && (
        <section className="panel" style={{ flex: "1 1 240px" }} aria-labelledby="next-title">
          <h2 id="next-title" className="section-title" style={{ marginBottom: 6 }}>
            Up next
          </h2>
          {upNext.map((game) => (
            <div key={game.appId} className="next-row">
              <GameArt appId={game.appId} className="next-art" />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 600, fontSize: 14 }}>{game.name}</div>
                <div className="muted" style={{ fontSize: 13 }}>
                  {hours(game.hoursPlayed)}, {game.cardsRemaining} left
                </div>
              </div>
            </div>
          ))}
          <a
            href="#games"
            style={{
              display: "inline-flex",
              alignItems: "center",
              minHeight: 40,
              marginTop: 4,
              fontSize: 14,
              fontWeight: 600,
            }}
          >
            All games
          </a>
        </section>
      )}
    </div>
  );
}

/**
 * Drops, finished games and state changes, newest last. role=log on the wrapper makes
 * new lines polite announcements; routine (dim) and verbose-only lines stay out.
 */
function Activity({ log }: { log: LogLine[] }): ReactNode {
  const lines = log
    .filter((line) => !line.verboseOnly && line.tone !== "dim")
    .slice(-ACTIVITY_LINES);
  return (
    <section className="panel" aria-labelledby="activity-title">
      <h2 id="activity-title" className="section-title" style={{ marginBottom: 14 }}>
        Activity
      </h2>
      <div role="log" aria-labelledby="activity-title">
        {lines.length === 0 ? (
          <p className="muted" style={{ margin: 0, fontSize: 14 }}>
            Nothing yet.
          </p>
        ) : (
          <ol className="activity">
            {lines.map((line) => {
              const { time, message } = splitStamp(line.text);
              return (
                <li key={line.id}>
                  {time && <time>{time}</time>}
                  <span className={`tone-${line.tone}`}>{message}</span>
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </section>
  );
}
