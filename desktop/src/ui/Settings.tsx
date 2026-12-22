import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import type { IdleMode, SortOrder } from "../../../src/config/settings.ts";
import type { ServeState } from "../../../src/serve/protocol.ts";
import { useCoreStore } from "../core/context.tsx";
import { type ShellPrefKey, type ShellPrefs, useShell } from "../core/shell.tsx";
import { plural } from "./format.ts";
import { Icon } from "./icons.tsx";
import { useToast } from "./toasts.tsx";

/** Steam accepts up to 32 games at once. */
const MAX_GAMES = 32;

const MODES: { mode: IdleMode; label: string; about: string }[] = [
  {
    mode: "default",
    label: "Default, recommended",
    about:
      "Steam rarely drops cards before a game has about 2 hours on record. Games under 2 hours idle together to get there, then each one idles alone, which drops faster.",
  },
  {
    mode: "solo",
    label: "Solo",
    about: "One game at a time from the start. Fewer games show as playing on your profile.",
  },
  {
    mode: "one-then-many",
    label: "One then many",
    about: "Games already past 2 hours go first, one at a time, then the rest together.",
  },
  {
    mode: "fast",
    label: "Fast",
    about:
      "All games idle together for 5 minutes, then each alone for 5 seconds, over and over. Friends see your status change constantly.",
  },
  {
    mode: "whitelist",
    label: "Whitelist",
    about: "Idles only the games on your whitelist, with no end, until you stop it.",
  },
];

const SORTS: { sort: SortOrder; label: string }[] = [
  { sort: "steam", label: "Steam order" },
  { sort: "most-drops", label: "Most cards left first" },
  { sort: "least-hours", label: "Fewest hours first" },
  { sort: "most-hours", label: "Most hours first" },
];

export function Settings({ state }: { state: ServeState }) {
  const store = useCoreStore();
  const { settings } = state;
  const privateSkipped = state.skipped.filter((g) => g.reason === "private").length;

  return (
    <>
      <div>
        <h1 className="page-title">Settings</h1>
        <p className="page-sub">Changes are saved as you make them.</p>
      </div>
      <div className="settings">
        <ModePicker state={state} />
        <div className="settings-side">
          <section className="panel" aria-labelledby="settings-idling">
            <h2 id="settings-idling" className="section-title">
              Idling
            </h2>
            <SettingRow label="Idle order" hint="Which games go first." htmlFor="settings-sort">
              <select
                id="settings-sort"
                className="field"
                value={settings.sort}
                onChange={(event) =>
                  store.send({ type: "setSort", sort: event.target.value as SortOrder })
                }
              >
                {SORTS.map((s) => (
                  <option key={s.sort} value={s.sort}>
                    {s.label}
                  </option>
                ))}
              </select>
            </SettingRow>
            <GamesAtOnce
              value={settings.maxGames}
              onChange={(maxGames) => store.send({ type: "setMaxGames", maxGames })}
            />
            <Toggle
              label="Skip private games"
              hint={`Leave out games you marked private in Steam.${
                settings.skipPrivateGames && privateSkipped > 0
                  ? ` ${plural(privateSkipped, "game")} right now.`
                  : ""
              }`}
              checked={settings.skipPrivateGames}
              onChange={(skip) => store.send({ type: "setSkipPrivateGames", skip })}
            />
            <Toggle
              label="Full game lists in Activity"
              hint="Name every game in a batch, not just how many."
              checked={state.verbose}
              onChange={(verbose) => store.send({ type: "setVerbose", verbose })}
            />
          </section>
          <ThisComputer />
          <AccountPanel account={state.account} />
        </div>
      </div>
    </>
  );
}

function ModePicker({ state }: { state: ServeState }) {
  const store = useCoreStore();
  const current = state.settings.mode;
  const whitelistEmpty = state.settings.whitelist.length === 0;
  return (
    <fieldset className="panel modes">
      <legend className="section-title">Idle mode</legend>
      {MODES.map(({ mode, label, about }) => {
        // An empty whitelist would idle nothing, so the mode waits for games.
        const blocked = mode === "whitelist" && whitelistEmpty && current !== "whitelist";
        const id = `mode-${mode}`;
        return (
          <div key={mode} className="mode" data-checked={current === mode || undefined}>
            <input
              id={id}
              type="radio"
              name="idle-mode"
              value={mode}
              checked={current === mode}
              disabled={blocked}
              aria-describedby={`${id}-about`}
              onChange={() => store.send({ type: "setMode", mode })}
            />
            <div>
              <label htmlFor={id} className="mode-label">
                {label}
              </label>
              <p id={`${id}-about`} className="mode-about">
                {about}
                {blocked && (
                  <>
                    {" "}
                    <span className="mode-warn">
                      <Icon name="warn" size={16} />
                      Your whitelist is empty.
                    </span>
                  </>
                )}
              </p>
              {blocked && (
                <a href="#lists" className="mode-link">
                  Add games to the whitelist
                </a>
              )}
            </div>
          </div>
        );
      })}
    </fieldset>
  );
}

function SettingRow({
  label,
  hint,
  htmlFor,
  children,
}: {
  label: string;
  hint: string;
  htmlFor: string;
  children: React.ReactNode;
}) {
  return (
    <div className="setting">
      <div className="setting-text">
        <label htmlFor={htmlFor} className="setting-label">
          {label}
        </label>
        <span id={`${htmlFor}-hint`} className="setting-hint">
          {hint}
        </span>
      </div>
      {children}
    </div>
  );
}

/** A switch: a checkbox that screen readers call a switch. */
function Toggle({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  const id = useId();
  return (
    <SettingRow label={label} hint={hint} htmlFor={id}>
      <input
        id={id}
        type="checkbox"
        role="switch"
        className="switch"
        checked={checked}
        aria-checked={checked}
        aria-describedby={`${id}-hint`}
        onChange={(event) => onChange(event.target.checked)}
      />
    </SettingRow>
  );
}

/**
 * One spinbutton: arrows ±1, Page Up/Down ±5, Home/End for the ends. The − and + buttons are
 * for the mouse only, so keyboard and screen reader users meet a single control.
 */
function GamesAtOnce({ value, onChange }: { value: number; onChange: (value: number) => void }) {
  const id = useId();
  // Shown at once, before the core confirms, so held keys don't wait on it.
  const [shown, setShown] = useState(value);
  // Read by keys pressed faster than React renders.
  const latest = useRef(value);
  useEffect(() => {
    latest.current = value;
    setShown(value);
  }, [value]);

  const change = (next: (current: number) => number) => {
    const clamped = Math.min(MAX_GAMES, Math.max(1, next(latest.current)));
    if (clamped === latest.current) return;
    latest.current = clamped;
    setShown(clamped);
    onChange(clamped);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    const step: Record<string, number> = {
      ArrowUp: 1,
      ArrowRight: 1,
      ArrowDown: -1,
      ArrowLeft: -1,
      PageUp: 5,
      PageDown: -5,
    };
    if (event.key in step) change((n) => n + (step[event.key] ?? 0));
    else if (event.key === "Home") change(() => 1);
    else if (event.key === "End") change(() => MAX_GAMES);
    else return;
    event.preventDefault();
  };

  return (
    <div className="setting">
      <div className="setting-text">
        <span id={`${id}-label`} className="setting-label">
          Games at once
        </span>
        <span id={`${id}-hint`} className="setting-hint">
          Steam allows up to {MAX_GAMES}.
        </span>
      </div>
      <div className="stepper">
        <button
          type="button"
          className="icon-btn"
          tabIndex={-1}
          aria-hidden="true"
          disabled={shown <= 1}
          onClick={() => change((n) => n - 1)}
        >
          <Icon name="minus" />
        </button>
        <div
          role="spinbutton"
          tabIndex={0}
          className="stepper-value"
          aria-labelledby={`${id}-label`}
          aria-describedby={`${id}-hint`}
          aria-valuemin={1}
          aria-valuemax={MAX_GAMES}
          aria-valuenow={shown}
          onKeyDown={onKeyDown}
        >
          {shown}
        </div>
        <button
          type="button"
          className="icon-btn"
          tabIndex={-1}
          aria-hidden="true"
          disabled={shown >= MAX_GAMES}
          onClick={() => change((n) => n + 1)}
        >
          <Icon name="plus" />
        </button>
      </div>
    </div>
  );
}

/** Only in the desktop app: how it behaves on this computer. */
function ThisComputer() {
  const shell = useShell();
  const toast = useToast();
  const [prefs, setPrefs] = useState<ShellPrefs | null>(null);

  useEffect(() => {
    if (!shell) return;
    let live = true;
    shell.getPrefs().then(
      (p) => live && setPrefs(p),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [shell]);

  if (!shell || !prefs) return null;
  const change = (key: ShellPrefKey) => (value: boolean) => {
    setPrefs({ ...prefs, [key]: value });
    shell.setPref(key, value).then(setPrefs, (error) => {
      setPrefs(prefs);
      toast({ icon: "warn", tone: "warn", text: String(error) });
    });
  };

  return (
    <section className="panel" aria-labelledby="settings-computer">
      <h2 id="settings-computer" className="section-title">
        This computer
      </h2>
      <Toggle
        label="Close to tray"
        hint="Closing the window keeps idling in the background. Quit from the tray icon."
        checked={prefs.closeToTray}
        onChange={change("closeToTray")}
      />
      <Toggle
        label="Start with the system"
        hint="Opens in the tray when you log in."
        checked={prefs.startWithSystem}
        onChange={change("startWithSystem")}
      />
      <Toggle
        label="Notify on card drops"
        hint="When the window is hidden or in the background."
        checked={prefs.notifyDrops}
        onChange={change("notifyDrops")}
      />
    </section>
  );
}

function AccountPanel({ account }: { account: string | null }) {
  const store = useCoreStore();
  const [asking, setAsking] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const close = () => {
    setAsking(false);
    requestAnimationFrame(() => triggerRef.current?.focus());
  };
  return (
    <section className="panel" aria-labelledby="settings-account">
      <h2 id="settings-account" className="section-title">
        Account
      </h2>
      <div className="setting">
        <div className="setting-text">
          <span className="setting-label">{account ?? "Not signed in"}</span>
          <span className="setting-hint">Signed in on this computer.</span>
        </div>
        <button
          ref={triggerRef}
          type="button"
          className="btn btn-danger"
          aria-haspopup="dialog"
          disabled={!account}
          onClick={() => setAsking(true)}
        >
          Sign out…
        </button>
      </div>
      {asking && account && (
        <SignOutDialog
          account={account}
          onCancel={close}
          onConfirm={() => {
            setAsking(false);
            store.send({ type: "logout" });
          }}
        />
      )}
    </section>
  );
}

/** Focus starts on Cancel, Tab stays inside, Escape cancels. */
function SignOutDialog({
  account,
  onCancel,
  onConfirm,
}: {
  account: string;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  useEffect(() => cancelRef.current?.focus(), []);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      event.preventDefault();
      onCancel();
      return;
    }
    if (event.key !== "Tab") return;
    const buttons = Array.from(ref.current?.querySelectorAll("button") ?? []);
    const first = buttons[0];
    const last = buttons[buttons.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first?.focus();
    }
  };

  return (
    <div className="scrim">
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby="sign-out-title"
        aria-describedby="sign-out-about"
        className="dialog"
        onKeyDown={onKeyDown}
      >
        <h2 id="sign-out-title" className="section-title">
          Sign out of {account}?
        </h2>
        <p id="sign-out-about" className="muted">
          Idling stops, and the saved sign-in on this computer is deleted. To sign in again, you
          scan a new QR code with the Steam app.
        </p>
        <div className="actions dialog-actions">
          <button ref={cancelRef} type="button" className="btn" onClick={onCancel}>
            Cancel
          </button>
          <button type="button" className="btn btn-danger" onClick={onConfirm}>
            Sign out
          </button>
        </div>
      </div>
    </div>
  );
}
