import QRCode from "qrcode";
import { useEffect, useMemo, useRef } from "react";
import type { ServeState } from "../../../src/serve/protocol.ts";
import type { LogLine } from "../../../src/ui/app-model.ts";
import { useCoreStore } from "../core/context.tsx";
import { splitStamp } from "./format.ts";
import { Icon } from "./icons.tsx";

const STEPS = [
  "Open the Steam app on your phone",
  "Tap the Steam Guard shield at the bottom",
  "Tap the QR icon and point the camera at this code",
];

/** The QR code as SVG squares. Black on white, as phone cameras expect. */
function QrCode({ text }: { text: string }) {
  const { size, cells } = useMemo(() => {
    const qr = QRCode.create(text, { errorCorrectionLevel: "M" });
    const n = qr.modules.size;
    const dark: [number, number][] = [];
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) if (qr.modules.get(x, y)) dark.push([x, y]);
    }
    return { size: n, cells: dark };
  }, [text]);
  const quiet = 2;
  const box = size + quiet * 2;
  const path = cells.map(([x, y]) => `M${x + quiet} ${y + quiet}h1v1h-1z`).join("");
  return (
    <svg
      role="img"
      aria-label="Sign-in QR code"
      className="qr"
      viewBox={`0 0 ${box} ${box}`}
      shapeRendering="crispEdges"
    >
      <rect width={box} height={box} fill="#fff" />
      <path d={path} fill="#101317" />
    </svg>
  );
}

/** Why the last sign-in ended, from the core's log, if it failed or was cancelled. */
function lastFailure(log: LogLine[]): string | null {
  for (let i = log.length - 1; i >= 0; i--) {
    const line = log[i];
    if (!line) continue;
    const { message } = splitStamp(line.text);
    if (message.startsWith("Sign-in failed") || message.startsWith("Sign-in cancelled")) {
      return message;
    }
    // A newer sign-in or anything that isn't an error ends the search.
    if (line.tone !== "error" && line.tone !== "dim") return null;
  }
  return null;
}

/**
 * Shown instead of the app while signed out or signing in. Asks the core for a code as
 * soon as it opens, and again only when asked after a failure.
 */
export function SignIn({ state, log }: { state: ServeState; log: LogLine[] }) {
  const store = useCoreStore();
  const signIn = state.signIn;
  const failure = state.phase === "signed-out" ? lastFailure(log) : null;
  const asked = useRef(false);

  useEffect(() => {
    if (state.phase === "signed-out" && !failure && !asked.current) {
      asked.current = true;
      store.send({ type: "login" });
    }
  }, [state.phase, failure, store]);

  const newCode = () => store.send({ type: "login" });
  const cancel = () => store.send({ type: "cancelLogin" });

  return (
    <div className="signin-page">
      <header className="brand">
        <span className="brand-mark" aria-hidden="true">
          <Icon name="card" size={20} />
        </span>
        Idle Master
      </header>
      <main className="signin-main" data-focus-home aria-labelledby="signin-title">
        <section className="panel signin-card" data-focus-home aria-labelledby="signin-title">
          <div className="qr-frame">
            {signIn && !failure ? (
              <QrCode text={signIn.qrUrl} />
            ) : (
              <div className="qr qr-empty" aria-hidden="true" />
            )}
          </div>
          <div className="signin-body">
            <h1 id="signin-title" className="page-title">
              Sign in with the Steam app
            </h1>
            <ol className="steps">
              {STEPS.map((step, i) => (
                <li key={step}>
                  <span className="step-n" aria-hidden="true">
                    {i + 1}
                  </span>
                  {step}
                </li>
              ))}
            </ol>
            <SignInStatus
              scanned={signIn?.scanned ?? false}
              waiting={signIn !== null && !failure}
              failure={failure}
              onNewCode={newCode}
              onCancel={cancel}
            />
            <p className="muted signin-note">
              No Steam Guard app? Run <code>idle-master login --password</code> in a terminal, then
              come back.
            </p>
          </div>
        </section>
        <p className="signin-saved">
          <Icon name="lock" size={16} />
          Idle Master saves only a sign-in token, never your password, in a file only your user can
          read. You can remove it from your Steam account's authorized devices at any time.
        </p>
      </main>
    </div>
  );
}

function SignInStatus({
  scanned,
  waiting,
  failure,
  onNewCode,
  onCancel,
}: {
  scanned: boolean;
  waiting: boolean;
  failure: string | null;
  onNewCode: () => void;
  onCancel: () => void;
}) {
  // One status region: its text changes as the sign-in moves on, and is announced.
  let message: string;
  if (failure) message = failure.endsWith(".") ? failure : `${failure}.`;
  else if (scanned) message = "Scanned. Approve the sign-in in the Steam app.";
  else if (waiting) message = "Waiting for a scan.";
  else message = "Getting a code from Steam…";
  return (
    <div className="signin-status">
      <div
        className={
          failure
            ? "status-line tone-error"
            : scanned
              ? "status-line tone-good"
              : "status-line muted"
        }
      >
        {failure ? (
          <Icon name="warn" size={16} />
        ) : scanned ? (
          <Icon name="phone" size={16} />
        ) : (
          <span className="spinner" aria-hidden="true" />
        )}
        <span role="status">{message}</span>
      </div>
      <div className="actions">
        {failure ? (
          <button type="button" className="btn btn-primary" onClick={onNewCode}>
            <Icon name="refresh" size={17} />
            New code
          </button>
        ) : (
          waiting && (
            <button type="button" className="btn" onClick={onCancel}>
              Cancel
            </button>
          )
        )}
      </div>
    </div>
  );
}
