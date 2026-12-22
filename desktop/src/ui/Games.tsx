import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { ServeState } from "../../../src/serve/protocol.ts";
import { useBlacklist } from "./blacklist.ts";
import { hours, plural, storePage } from "./format.ts";
import { GameArt } from "./GameArt.tsx";
import {
  FILTERS,
  type Filter,
  gameRows,
  matchesFilter,
  matchesSearch,
  SORTS,
  type SortBy,
  STATUS_LABEL,
  STATUS_PILL,
  sortRows,
} from "./games-model.ts";
import { Icon } from "./icons.tsx";
import { MenuButton } from "./Menu.tsx";

/** Wait for a pause in typing, so results are announced once and not per letter. */
const ANNOUNCE_MS = 600;

export function Games({ state }: { state: ServeState }) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [sortBy, setSortBy] = useState<SortBy>("order");
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const searchRef = useRef<HTMLInputElement>(null);
  const searchId = useId();
  const sortId = useId();

  const all = useMemo(() => gameRows(state), [state]);
  const counts = useMemo(
    () =>
      Object.fromEntries(
        FILTERS.map((f) => [f.id, all.filter((r) => matchesFilter(r, f.id)).length]),
      ),
    [all],
  ) as Record<Filter, number>;
  const rows = sortRows(
    all.filter((r) => matchesFilter(r, filter) && matchesSearch(r, query)),
    sortBy,
  );
  const blacklist = state.settings.blacklist;

  const found =
    query.trim() === ""
      ? ""
      : rows.length === 0
        ? "No games match."
        : `${plural(rows.length, "game")} found.`;
  const [announced, setAnnounced] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setAnnounced(found), ANNOUNCE_MS);
    return () => clearTimeout(timer);
  }, [found]);

  // Ctrl+F (Cmd+F on a Mac) jumps to the search field.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "f") {
        event.preventDefault();
        searchRef.current?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const { add: addToBlacklist, remove: removeFromBlacklist } = useBlacklist();

  const toggle = (id: number) => {
    const next = new Set(selected);
    if (!next.delete(id)) next.add(id);
    setSelected(next);
  };
  const visibleIds = rows.map((r) => r.appId);
  const allVisibleSelected = visibleIds.length > 0 && visibleIds.every((id) => selected.has(id));
  const someVisibleSelected = visibleIds.some((id) => selected.has(id));

  const left = state.dropsLeft;
  const sub =
    state.lastScan === null
      ? "Games from earlier runs. Start idling to scan your badges again."
      : `${plural(left ?? 0, "card")} left across ${plural(
          state.lastScan.filter((g) => g.cardsRemaining > 0).length,
          "game",
        )}.`;

  return (
    <>
      <div className="page-head">
        <div>
          <h1 className="page-title">Games</h1>
          <p className="page-sub">{sub}</p>
        </div>
      </div>

      <div className="toolbar">
        <div className="field search">
          <Icon name="search" size={18} />
          <label htmlFor={searchId} className="visually-hidden">
            Search games
          </label>
          <input
            ref={searchRef}
            id={searchId}
            type="search"
            placeholder="Search games"
            value={query}
            aria-keyshortcuts="Control+F"
            onChange={(e) => setQuery(e.target.value)}
          />
          {/* biome-ignore lint/a11y/noAriaHiddenOnFocusable: kbd is not focusable */}
          <kbd aria-hidden="true">Ctrl F</kbd>
        </div>
        <fieldset className="chips">
          <legend className="visually-hidden">Show</legend>
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              className="chip"
              aria-pressed={filter === f.id}
              onClick={() => setFilter(f.id)}
            >
              {f.label} <span className="chip-count">{counts[f.id]}</span>
            </button>
          ))}
        </fieldset>
        <div className="sort">
          <label htmlFor={sortId} className="muted">
            Sort by
          </label>
          <select
            id={sortId}
            className="field"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as SortBy)}
          >
            {SORTS.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Always in the page, so screen readers hear it change. */}
      <p className="visually-hidden" role="status">
        {announced}
      </p>

      {selected.size > 0 && (
        <section className="bulk" aria-label="Selected games">
          <strong>{selected.size} selected</strong>
          <div className="actions">
            <button
              type="button"
              className="btn"
              onClick={() => {
                addToBlacklist([...selected]);
                setSelected(new Set());
              }}
            >
              <Icon name="block" size={17} />
              Blacklist
            </button>
            <button type="button" className="btn btn-text" onClick={() => setSelected(new Set())}>
              Clear
            </button>
          </div>
        </section>
      )}

      {all.length === 0 ? (
        <section className="panel">
          <p className="muted" style={{ margin: 0 }}>
            No games yet. Start idling once and Idle Master reads your badge pages.
          </p>
        </section>
      ) : (
        <div className="panel table-wrap">
          <table className="games">
            <caption className="visually-hidden">
              {plural(rows.length, "game")}
              {query ? ` matching "${query}"` : ""}
            </caption>
            <thead>
              <tr>
                <th scope="col" className="col-check">
                  <input
                    type="checkbox"
                    aria-label="Select all shown games"
                    checked={allVisibleSelected}
                    ref={(el) => {
                      if (el) el.indeterminate = someVisibleSelected && !allVisibleSelected;
                    }}
                    onChange={() => {
                      const next = new Set(selected);
                      for (const id of visibleIds) {
                        if (allVisibleSelected) next.delete(id);
                        else next.add(id);
                      }
                      setSelected(next);
                    }}
                  />
                </th>
                <th scope="col">Game</th>
                <th scope="col" className="num">
                  Played
                </th>
                <th scope="col">Cards</th>
                <th scope="col">Status</th>
                <th scope="col">
                  <span className="visually-hidden">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && (
                <tr>
                  <td colSpan={6} className="muted">
                    No games match.
                  </td>
                </tr>
              )}
              {rows.map((row) => {
                const listed = blacklist.includes(row.appId);
                return (
                  <tr key={row.appId} aria-selected={selected.has(row.appId)}>
                    <td className="col-check">
                      <input
                        type="checkbox"
                        aria-label={`Select ${row.name}`}
                        checked={selected.has(row.appId)}
                        onChange={() => toggle(row.appId)}
                      />
                    </td>
                    <th scope="row">
                      <span className="game-cell">
                        <GameArt appId={row.appId} className="row-art" />
                        {row.name}
                      </span>
                    </th>
                    <td className="num">{hours(row.hoursPlayed)}</td>
                    <td>
                      <span className={row.cardsRemaining > 0 ? "left" : "muted"}>
                        {row.cardsRemaining} left
                      </span>
                    </td>
                    <td>
                      <span className={STATUS_PILL[row.status]}>{STATUS_LABEL[row.status]}</span>
                    </td>
                    <td className="col-menu">
                      <MenuButton
                        label={`More actions for ${row.name}`}
                        separatorBefore={1}
                        items={[
                          { label: "Open store page", icon: "ext", href: storePage(row.appId) },
                          listed
                            ? {
                                label: "Remove from blacklist",
                                icon: "check",
                                onSelect: () => removeFromBlacklist(row.appId),
                              }
                            : {
                                label: "Blacklist this game",
                                icon: "block",
                                danger: true,
                                onSelect: () => addToBlacklist([row.appId]),
                              },
                        ]}
                      >
                        <Icon name="more" />
                      </MenuButton>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
