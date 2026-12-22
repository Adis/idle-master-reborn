import type { ServeState } from "../../../src/serve/protocol.ts";
import type { Totals } from "../../../src/stats/stats.ts";
import { duration, hours, plural } from "./format.ts";
import { GameArt } from "./GameArt.tsx";

/** Rows in "Most cards left". */
const TOP = 5;

export function Stats({ state }: { state: ServeState }) {
  const all = state.allTime;
  const left = [...(state.lastScan ?? [])]
    .sort((a, b) => b.cardsRemaining - a.cardsRemaining)
    .slice(0, TOP);

  return (
    <>
      <div>
        <h1 className="page-title">Stats</h1>
        {all && all.runs > 0 ? (
          <p className="stats-lead">
            <strong className="accent">{all.cardsDropped}</strong>{" "}
            {all.cardsDropped === 1 ? "card" : "cards"} collected from{" "}
            <strong>{all.gamesFinished}</strong> finished{" "}
            {all.gamesFinished === 1 ? "game" : "games"}, over{" "}
            <strong>{duration(all.idledMs)}</strong> of idling in {plural(all.runs, "run")}.
            {state.dropsLeft !== null && (
              <>
                {" "}
                <strong className="accent">{state.dropsLeft}</strong>{" "}
                {state.dropsLeft === 1 ? "card is" : "cards are"} still to drop.
              </>
            )}
          </p>
        ) : (
          <p className="page-sub">No runs yet. Start idling and your totals show up here.</p>
        )}
      </div>
      <div className="stats">
        <TotalsPanel title="This run" totals={state.run} />
        {all && <TotalsPanel title="All time" totals={all} runs={all.runs} />}
      </div>
      <section className="panel table-wrap" aria-labelledby="stats-left">
        <h2 id="stats-left" className="section-title stats-table-title">
          Most cards left
        </h2>
        {left.length === 0 ? (
          <p className="muted stats-empty">
            {state.lastScan
              ? "Every card has dropped."
              : "Shows after the first scan of your badges, when you start idling."}
          </p>
        ) : (
          <table className="games">
            <thead>
              <tr>
                <th scope="col">Game</th>
                <th scope="col" className="num">
                  Cards left
                </th>
                <th scope="col" className="num">
                  Hours
                </th>
              </tr>
            </thead>
            <tbody>
              {left.map((game) => (
                <tr key={game.appId}>
                  <th scope="row">
                    <div className="game-cell">
                      <GameArt appId={game.appId} className="row-art" />
                      {game.name}
                    </div>
                  </th>
                  <td className="num accent">{game.cardsRemaining}</td>
                  <td className="num">{hours(game.hoursPlayed)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  );
}

function TotalsPanel({ title, totals, runs }: { title: string; totals: Totals; runs?: number }) {
  const id = `stats-${title.toLowerCase().replace(/\W+/g, "-")}`;
  return (
    <section className="panel" aria-labelledby={id}>
      <h2 id={id} className="section-title">
        {title}
      </h2>
      <dl className="totals">
        <div>
          <dt>Cards dropped</dt>
          <dd className="accent">{totals.cardsDropped}</dd>
        </div>
        <div>
          <dt>Games finished</dt>
          <dd>{totals.gamesFinished}</dd>
        </div>
        <div>
          <dt>Time idled</dt>
          <dd>{duration(totals.idledMs)}</dd>
        </div>
        {runs !== undefined && (
          <div>
            <dt>Runs</dt>
            <dd>{runs}</dd>
          </div>
        )}
      </dl>
    </section>
  );
}
