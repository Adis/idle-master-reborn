import { useEffect, useRef, useState } from "react";
import type { ServeState } from "../../../src/serve/protocol.ts";
import { useCore } from "../core/context.tsx";
import { Games } from "./Games.tsx";
import { Icon, type IconName } from "./icons.tsx";
import { keepFocus } from "./keep-focus.ts";
import { Lists } from "./Lists.tsx";
import { NowIdling } from "./NowIdling.tsx";
import { Settings } from "./Settings.tsx";
import { SignIn } from "./SignIn.tsx";
import { Stats } from "./Stats.tsx";
import { ToastProvider, useToast } from "./toasts.tsx";

export type Screen = "now" | "games" | "lists" | "stats" | "settings";

const NAV: { screen: Screen; label: string; icon: IconName }[] = [
  { screen: "now", label: "Now idling", icon: "play" },
  { screen: "games", label: "Games", icon: "games" },
  { screen: "lists", label: "Lists", icon: "list" },
  { screen: "stats", label: "Stats", icon: "chart" },
  { screen: "settings", label: "Settings", icon: "gear" },
];

export function App() {
  useEffect(keepFocus, []);
  return (
    <ToastProvider>
      <ErrorToasts />
      <Screens />
    </ToastProvider>
  );
}

/** A command the core turned down shows as a warning toast. */
function ErrorToasts() {
  const { lastError, errors } = useCore();
  const toast = useToast();
  const shown = useRef(errors);
  useEffect(() => {
    if (errors === shown.current || !lastError) return;
    shown.current = errors;
    toast({ icon: "warn", tone: "warn", text: lastError });
  }, [errors, lastError, toast]);
  return null;
}

function Screens() {
  const { connected, state, version, log } = useCore();
  const [screen, setScreen] = useState<Screen>(screenFromHash);
  const mainRef = useRef<HTMLElement>(null);
  const label = NAV.find((n) => n.screen === screen)?.label ?? "";

  // Screens are #now, #games… so links and Back work like pages.
  useEffect(() => {
    const onHash = () => {
      setScreen(screenFromHash());
      // Move focus to the new screen, as a page load would.
      requestAnimationFrame(() => mainRef.current?.focus());
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  useEffect(() => {
    document.title = `${label} · Idle Master`;
  }, [label]);

  if (connected && (state?.phase === "signed-out" || state?.phase === "signing-in")) {
    return <SignIn state={state} log={log} />;
  }

  return (
    <div className="shell">
      <aside className="side">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            <Icon name="card" size={20} />
          </span>
          Idle Master
        </div>
        <Account state={state} />
        <nav className="nav" aria-label="Main">
          {NAV.map((item) => (
            <a
              key={item.screen}
              href={`#${item.screen}`}
              aria-current={item.screen === screen ? "page" : undefined}
            >
              <Icon name={item.icon} />
              <span className="label">{item.label}</span>
            </a>
          ))}
        </nav>
        <div className="side-foot">
          <Status connected={connected} state={state} />
          {version && <div>Version {version}</div>}
        </div>
      </aside>
      <main ref={mainRef} className="main" data-focus-home tabIndex={-1} aria-label={label}>
        {!connected && state === null ? (
          <p className="muted">Starting Idle Master…</p>
        ) : !connected ? (
          <div className="banner" role="alert">
            <Icon name="warn" />
            Lost the connection to the idler. Trying again…
          </div>
        ) : null}
        {state &&
          (screen === "now" ? (
            <NowIdling />
          ) : screen === "games" ? (
            <Games state={state} />
          ) : screen === "lists" ? (
            <Lists state={state} />
          ) : screen === "stats" ? (
            <Stats state={state} />
          ) : (
            <Settings state={state} />
          ))}
      </main>
    </div>
  );
}

function screenFromHash(): Screen {
  const hash = window.location.hash.slice(1);
  return NAV.some((n) => n.screen === hash) ? (hash as Screen) : "now";
}

function Account({ state }: { state: ServeState | null }) {
  const name = state?.account;
  if (!name) return null;
  const initials =
    name
      .replace(/[^\p{L}\p{N}]/gu, "")
      .slice(0, 2)
      .toUpperCase() || "?";
  return (
    <div className="account">
      <span className="avatar" aria-hidden="true">
        {initials}
      </span>
      <div>
        <div className="account-name">{name}</div>
        <div className="account-sub">Signed in</div>
      </div>
    </div>
  );
}

function Status({ connected, state }: { connected: boolean; state: ServeState | null }) {
  let text = "Not idling";
  let color = "var(--mute)";
  if (!connected) {
    text = "Not connected";
    color = "var(--red)";
  } else if (state?.phase === "idling" && state.idling) {
    const n = state.idling.games.length;
    text = `Idling ${n} ${n === 1 ? "game" : "games"}`;
    color = "var(--green)";
  } else if (state?.phase === "paused") {
    text = "Paused";
    color = "var(--orange)";
  } else if (state?.phase === "busy-elsewhere") {
    text = "Waiting: Steam in use";
    color = "var(--orange)";
  } else if (state?.phase === "scanning" || state?.phase === "connecting") {
    text = "Starting";
    color = "var(--blue)";
  }
  return (
    <div className="side-status">
      <span className="dot" style={{ background: color }} aria-hidden="true" />
      {text}
    </div>
  );
}
