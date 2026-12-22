import { type ReactNode, useId, useRef, useState } from "react";
import type { ServeState } from "../../../src/serve/protocol.ts";
import type { BadgeGame } from "../../../src/steam/community/badges.ts";
import { useCoreStore } from "../core/context.tsx";
import { plural } from "./format.ts";
import { GameArt } from "./GameArt.tsx";
import { Icon } from "./icons.tsx";

type ListName = "blacklist" | "whitelist";
const MATCHES = 6;

export function Lists({ state }: { state: ServeState }) {
  const privateSkipped = state.skipped.filter((g) => g.reason === "private").length;
  const whitelistMode = state.settings.mode === "whitelist";
  return (
    <>
      <div>
        <h1 className="page-title">Lists</h1>
        <p className="page-sub">
          Two lists of games, each with one job. Private games are handled by a setting, not by
          these lists.
        </p>
      </div>
      <div className="lists">
        <ListPanel
          list="blacklist"
          title="Blacklist"
          about="Never idled, in any mode."
          addLabel="Blacklist"
          empty="Games you never want idled, such as ones you'd rather keep at 0 hours."
          state={state}
        />
        <ListPanel
          list="whitelist"
          title="Whitelist"
          about={
            whitelistMode
              ? "Whitelist mode is on: these games idle, and nothing else, with no end."
              : `Only used in Whitelist mode, which idles these games and nothing else, with no end. Your mode is ${modeName(state.settings.mode)}, so this list does nothing right now.`
          }
          addLabel="Whitelist"
          empty="Useful for games you want hours in, even after their cards are done."
          state={state}
        >
          {state.settings.skipPrivateGames && privateSkipped > 0 && (
            <p className="list-note">
              <Icon name="lock" size={16} />
              <span>
                {plural(privateSkipped, "private game")} {privateSkipped === 1 ? "is" : "are"}{" "}
                skipped because "Skip private games" is on.{" "}
                <a href="#settings">Change in Settings</a>
              </span>
            </p>
          )}
        </ListPanel>
      </div>
    </>
  );
}

function modeName(mode: string): string {
  return mode.charAt(0).toUpperCase() + mode.slice(1).replace(/-/g, " ");
}

/** "570" → 570, for adding a game no scan has seen. */
function appIdFrom(text: string): number | null {
  if (!/^\d{1,10}$/.test(text.trim())) return null;
  const n = Number(text.trim());
  return n > 0 ? n : null;
}

function fold(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
}

/** The name with the matched part marked, for sighted users; the text reads the same. */
function Highlight({ text, query }: { text: string; query: string }) {
  const at = fold(text).indexOf(fold(query.trim()));
  if (at < 0 || query.trim() === "") return <>{text}</>;
  const end = at + query.trim().length;
  return (
    <>
      {text.slice(0, at)}
      <mark>{text.slice(at, end)}</mark>
      {text.slice(end)}
    </>
  );
}

function ListPanel({
  list,
  title,
  about,
  addLabel,
  empty,
  state,
  children,
}: {
  list: ListName;
  title: string;
  about: string;
  addLabel: string;
  empty: string;
  state: ServeState;
  children?: ReactNode;
}) {
  const store = useCoreStore();
  const [query, setQuery] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const searchId = useId();
  const hintId = useId();
  const ids = state.settings[list];
  const known = new Map(state.knownGames.map((g) => [g.appId, g]));
  const listed = ids.map(
    (id) => known.get(id) ?? { appId: id, name: `App ${id}`, cardsRemaining: -1, hoursPlayed: 0 },
  );

  const save = (next: number[]) => store.send({ type: "setList", list, appIds: next });
  const add = (id: number) => {
    save([...ids, id]);
    setQuery("");
    searchRef.current?.focus();
  };

  const q = fold(query.trim());
  const matches: BadgeGame[] =
    q === ""
      ? []
      : state.knownGames
          .filter((g) => !ids.includes(g.appId) && fold(g.name).includes(q))
          .slice(0, MATCHES);
  const typedId = appIdFrom(query);
  const offerId =
    typedId !== null && !ids.includes(typedId) && !matches.some((g) => g.appId === typedId);

  return (
    <section className="panel list-panel" data-focus-home aria-labelledby={titleId}>
      <div className="list-head">
        <h2 id={titleId} className="section-title" style={{ margin: 0 }}>
          {title}
        </h2>
        <span className="muted" style={{ fontSize: 14 }}>
          {ids.length === 0 ? "Empty" : plural(ids.length, "game")}
        </span>
      </div>
      <p className="muted list-about">{about}</p>

      {listed.length === 0 ? (
        <div className="list-empty">
          <Icon name="list" size={22} />
          <strong>No games yet</strong>
          <span className="muted">{empty}</span>
          <button type="button" className="btn" onClick={() => searchRef.current?.focus()}>
            <Icon name="plus" size={17} />
            Add games
          </button>
        </div>
      ) : (
        <ul className="list-rows" aria-label={`Games in the ${list}`}>
          {listed.map((game) => (
            <li key={game.appId}>
              <GameArt appId={game.appId} className="next-art" />
              <span className="list-name">
                <span>{game.name}</span>
                {game.cardsRemaining >= 0 && (
                  <span className="muted" style={{ fontSize: 13 }}>
                    {plural(game.cardsRemaining, "card")} left
                  </span>
                )}
              </span>
              <button
                type="button"
                className="btn"
                aria-label={`Remove ${game.name} from the ${list}`}
                onClick={() => save(ids.filter((id) => id !== game.appId))}
              >
                <Icon name="x" size={17} />
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="field search">
        <Icon name="search" size={18} />
        <label htmlFor={searchId} className="visually-hidden">
          Add a game to the {list}
        </label>
        <input
          ref={searchRef}
          id={searchId}
          type="search"
          placeholder="Add a game: name or app ID"
          aria-describedby={hintId}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      {(matches.length > 0 || offerId) && (
        <ul className="list-rows list-matches" aria-label={`Games to add to the ${list}`}>
          {matches.map((game) => (
            <li key={game.appId}>
              <GameArt appId={game.appId} className="next-art" />
              <span className="list-name">
                <span>
                  <Highlight text={game.name} query={query} />
                </span>
              </span>
              <button
                type="button"
                className="btn"
                aria-label={`${addLabel} ${game.name}`}
                onClick={() => add(game.appId)}
              >
                <Icon name="plus" size={17} />
                {addLabel}
              </button>
            </li>
          ))}
          {offerId && typedId !== null && (
            <li>
              <span className="list-name">
                <span>App {typedId}</span>
                <span className="muted" style={{ fontSize: 13 }}>
                  Not in your scans yet
                </span>
              </span>
              <button
                type="button"
                className="btn"
                aria-label={`${addLabel} app ${typedId}`}
                onClick={() => add(typedId)}
              >
                <Icon name="plus" size={17} />
                {addLabel}
              </button>
            </li>
          )}
        </ul>
      )}
      {q !== "" && matches.length === 0 && !offerId && (
        <p className="muted" style={{ margin: 0, fontSize: 14 }} role="status">
          No game in your scans matches.
        </p>
      )}
      <p id={hintId} className="muted" style={{ margin: 0, fontSize: 13 }}>
        Names come from your past scans. An app ID works too.
      </p>
      {children}
    </section>
  );
}
