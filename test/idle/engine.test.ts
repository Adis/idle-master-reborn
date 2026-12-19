import { describe, expect, test } from "bun:test";
import { DEFAULT_SETTINGS, type Settings } from "../../src/config/settings.ts";
import { EngineControl } from "../../src/idle/control.ts";
import { type EngineEvent, runEngine, sortGames, TIMINGS } from "../../src/idle/engine.ts";
import { game, SimSteam } from "./sim.ts";

const HOUR = 3_600_000;

function start(
  sim: SimSteam,
  settings: Partial<Settings> = {},
  controller = new AbortController(),
  control?: EngineControl,
) {
  const events: EngineEvent[] = [];
  const result = runEngine(
    { ...DEFAULT_SETTINGS, ...settings },
    {
      clock: sim,
      random: () => 0.5,
      backend: sim,
      scan: sim.scan,
      check: sim.check,
      emit: (e) => events.push(e),
      isFatal: (e) => e instanceof Error && e.message === "fatal",
    },
    controller.signal,
    control,
  );
  return { events, result, controller };
}

const types = (events: EngineEvent[]) =>
  events.filter((e) => e.type !== "idled").map((e) => e.type);

describe("default mode", () => {
  test("idles games under 2 hours together, then the rest one at a time, until no drops are left", async () => {
    const sim = new SimSteam([game(1, 0, 3), game(2, 0.5, 2), game(3, 5, 4)]);
    const { events, result } = start(sim);
    expect(await result).toBe("done");
    expect(sim.games.every((g) => g.cardsRemaining === 0)).toBe(true);

    const idling = events.filter((e) => e.type === "idling");
    expect(idling[0]).toMatchObject({ how: "together" });
    expect(idling[0]?.type === "idling" && idling[0].games.map((g) => g.appId)).toEqual([1, 2]);
    expect(idling.at(-1)).toMatchObject({ how: "solo" });
    expect(types(events).at(-1)).toBe("done");
    expect(sim.playing).toEqual([]);
  });

  test("reports drops as they fall, and each finished game", async () => {
    const sim = new SimSteam([game(1, 3, 2)]);
    const { events, result } = start(sim);
    await result;
    const dropped = events
      .filter((e) => e.type === "drop")
      .reduce((n, e) => n + (e.type === "drop" ? e.dropped : 0), 0);
    expect(dropped).toBe(2);
    expect(events.filter((e) => e.type === "game-done")).toHaveLength(1);
  });

  test("checks a solo game every 15 minutes, every 5 with one drop left", async () => {
    const sim = new SimSteam([game(1, 3, 1)]);
    const { events, result } = start(sim);
    await result;
    const first = events.find((e) => e.type === "idling");
    expect(first).toMatchObject({ how: "solo", nextCheckMs: TIMINGS.soloLastDropCheck });
  });

  test("never plays more than maxGames at once", async () => {
    const games = Array.from({ length: 40 }, (_, i) => game(i + 1, 0, 1));
    const sim = new SimSteam(games);
    const { result } = start(sim, { maxGames: 30 });
    await result;
    expect(sim.maxConcurrent).toBe(30);
  });

  test("ends at once when nothing has drops left", async () => {
    const sim = new SimSteam([game(1, 10, 0)]);
    const { events, result } = start(sim);
    expect(await result).toBe("done");
    expect(types(events)).toEqual(["scanned", "done"]);
    expect(sim.history.every((h) => h.appIds.length === 0)).toBe(true);
  });
});

test("solo mode never idles two games at once", async () => {
  const sim = new SimSteam([game(1, 0, 1), game(2, 0, 1), game(3, 0, 1)]);
  const { result } = start(sim, { mode: "solo" });
  expect(await result).toBe("done");
  expect(sim.maxConcurrent).toBe(1);
});

test("one-then-many idles games past 2 hours first, one at a time", async () => {
  const sim = new SimSteam([game(1, 0, 1), game(2, 0, 1), game(3, 4, 1)]);
  const { events, result } = start(sim, { mode: "one-then-many" });
  await result;
  const firstIdling = events.find((e) => e.type === "idling");
  expect(firstIdling).toMatchObject({
    how: "solo",
    games: [expect.objectContaining({ appId: 3 })],
  });
  expect(events.some((e) => e.type === "idling" && e.how === "together")).toBe(true);
});

test("fast mode cycles: together for 5 minutes, then each game alone for 5 seconds", async () => {
  const sim = new SimSteam([game(1, 3, 1), game(2, 3, 1)]);
  const { result } = start(sim, { mode: "fast" });
  await result;
  const sets = sim.history.map((h) => h.appIds.join(","));
  expect(sets.slice(0, 5)).toEqual(["1,2", "", "1", "2", ""]);
  const [together, gap, one, two] = sim.history;
  expect((gap?.at ?? 0) - (together?.at ?? 0)).toBe(TIMINGS.fastTogether);
  expect((two?.at ?? 0) - (one?.at ?? 0)).toBe(TIMINGS.fastEach);
});

describe("whitelist mode", () => {
  test("idles the listed apps without checking drops until stopped", async () => {
    const sim = new SimSteam([]);
    const controller = new AbortController();
    sim.onTick = (s) => {
      if (s.time >= 3 * HOUR) controller.abort();
    };
    const { events, result } = start(sim, { mode: "whitelist", whitelist: [10, 20] }, controller);
    expect(await result).toBe("stopped");
    expect(sim.history[0]?.appIds).toEqual([10, 20]);
    expect(sim.scans + sim.checks).toBe(0);
    expect(types(events)).toEqual(["idling", "stopped"]);
    expect(sim.playing).toEqual([]);
  });

  test("with an empty whitelist there is nothing to do", async () => {
    const { result } = start(new SimSteam([]), { mode: "whitelist" });
    expect(await result).toBe("done");
  });
});

test("time blocked by playing elsewhere does not count, and games are resent after", async () => {
  const sim = new SimSteam([game(1, 3, 5)]);
  let blockedOnce = false;
  sim.onTick = (s) => {
    if (!blockedOnce && s.time >= 5 * 60_000) {
      blockedOnce = true;
      s.setBlocked(true);
      setTimeout(() => s.setBlocked(false), 5);
    }
  };
  const { events, result } = start(sim);
  await result;
  const kinds = types(events);
  expect(kinds).toContain("paused");
  expect(kinds.indexOf("resumed")).toBeGreaterThan(kinds.indexOf("paused"));
  // After resuming, the same game is sent again.
  const resentAfterBlock = sim.history.filter((h) => h.appIds.join() === "1").length;
  expect(resentAfterBlock).toBeGreaterThanOrEqual(2);
});

test("Ctrl+C stops idling and clears the games", async () => {
  const sim = new SimSteam([game(1, 0, 3), game(2, 0, 3)]);
  const controller = new AbortController();
  sim.onTick = (s) => {
    if (s.time >= HOUR) controller.abort();
  };
  const { events, result } = start(sim, {}, controller);
  expect(await result).toBe("stopped");
  expect(types(events).at(-1)).toBe("stopped");
  expect(sim.playing).toEqual([]);
});

test("retries failed scans with a growing wait, but not fatal errors", async () => {
  const sim = new SimSteam([game(1, 3, 1)]);
  let failures = 2;
  const realScan = sim.scan;
  sim.scan = async () => {
    if (failures-- > 0) throw new Error("502");
    return realScan();
  };
  const { events, result } = start(sim);
  expect(await result).toBe("done");
  const waits = events.flatMap((e) => (e.type === "retry" ? [e.waitMs] : []));
  expect(waits).toEqual([TIMINGS.retryMin, TIMINGS.retryMin * 2]);

  const fatal = new SimSteam([game(1, 3, 1)]);
  fatal.scan = async () => {
    throw new Error("fatal");
  };
  await expect(start(fatal).result).rejects.toThrow("fatal");
  expect(fatal.playing).toEqual([]);
});

test("sort orders", () => {
  const games = [game(1, 5, 1), game(2, 1, 3), game(3, 9, 2)];
  const ids = (order: Settings["sort"]) => sortGames(games, order).map((g) => g.appId);
  expect(ids("steam")).toEqual([1, 2, 3]);
  expect(ids("most-drops")).toEqual([2, 3, 1]);
  expect(ids("least-hours")).toEqual([2, 1, 3]);
  expect(ids("most-hours")).toEqual([3, 1, 2]);
});

describe("user controls", () => {
  const settings = (more: Partial<Settings> = {}) => ({ ...DEFAULT_SETTINGS, ...more });

  test("pause stops playing and resume picks up where it left off", async () => {
    const sim = new SimSteam([game(1, 3, 1)]);
    const control = new EngineControl(settings());
    let pausedAt = -1;
    sim.onTick = (s) => {
      if (pausedAt < 0 && s.time >= 60_000) {
        pausedAt = s.time;
        control.pause();
        setTimeout(() => control.resume(), 5);
      }
    };
    const { events, result } = start(sim, {}, new AbortController(), control);
    expect(await result).toBe("done");
    expect(types(events)).toContain("user-paused");
    expect(types(events)).toContain("user-resumed");
    const pausedEntry = sim.history.find((h) => h.at === pausedAt && h.appIds.length === 0);
    expect(pausedEntry).toBeDefined();
    expect(sim.history.some((h) => h.at === pausedAt && h.appIds[0] === 1)).toBe(true);
  });

  test("skip moves the solo game to the end of the queue", async () => {
    const sim = new SimSteam([game(1, 3, 1), game(2, 3, 1)]);
    const control = new EngineControl(settings({ mode: "solo" }));
    let skipped = false;
    sim.onTick = () => {
      if (!skipped) {
        skipped = true;
        control.skip();
      }
    };
    const { events, result } = start(sim, { mode: "solo" }, new AbortController(), control);
    expect(await result).toBe("done");
    expect(events.find((e) => e.type === "skipped")).toMatchObject({ game: { appId: 1 } });
    const done = events
      .filter((e) => e.type === "game-done")
      .map((e) => e.type === "game-done" && e.game.appId);
    expect(done).toEqual([2, 1]);
  });

  test("skip while games idle together is refused", async () => {
    const sim = new SimSteam([game(1, 0, 1), game(2, 0, 1)]);
    const control = new EngineControl(settings());
    let skipped = false;
    sim.onTick = () => {
      if (!skipped) {
        skipped = true;
        control.skip();
      }
    };
    const { events, result } = start(sim, {}, new AbortController(), control);
    await result;
    expect(types(events)).toContain("skip-unavailable");
  });

  test("a settings change applies at once", async () => {
    const sim = new SimSteam([game(1, 0, 1), game(2, 0, 1)]);
    const control = new EngineControl(settings());
    let changed = false;
    sim.onTick = () => {
      if (!changed) {
        changed = true;
        control.update(settings({ mode: "solo" }));
      }
    };
    const { events, result } = start(sim, {}, new AbortController(), control);
    await result;
    expect(types(events)).toContain("settings-applied");
    expect(sim.maxConcurrent).toBe(2);
    const afterChange = events.slice(events.findIndex((e) => e.type === "settings-applied"));
    expect(
      afterChange
        .filter((e) => e.type === "idling")
        .every((e) => e.type === "idling" && e.how === "solo"),
    ).toBe(true);
  });

  test("reports idled time for statistics, without paused or blocked time", async () => {
    const sim = new SimSteam([game(1, 3, 1)]);
    const { events, result } = start(sim);
    await result;
    const idled = events.reduce((n, e) => n + (e.type === "idled" ? e.ms : 0), 0);
    expect(idled).toBe(20 * 60_000);
  });

  test("Ctrl+C while paused stops", async () => {
    const sim = new SimSteam([game(1, 3, 5)]);
    const control = new EngineControl(settings());
    const controller = new AbortController();
    sim.onTick = () => {
      if (!control.paused) {
        control.pause();
        setTimeout(() => controller.abort(), 5);
      }
    };
    const { result } = start(sim, {}, controller, control);
    expect(await result).toBe("stopped");
    expect(sim.playing).toEqual([]);
  });
});

describe("stopping", () => {
  test("a stop while the badge pages load ends the run instead of idling", async () => {
    const sim = new SimSteam([game(1, 0, 3), game(2, 0, 2)]);
    let finishScan: () => void = () => {};
    const slowScan = async () => {
      await new Promise<void>((resolve) => {
        finishScan = resolve;
      });
      return sim.scan();
    };
    const controller = new AbortController();
    const events: EngineEvent[] = [];
    const result = runEngine(
      DEFAULT_SETTINGS,
      {
        clock: sim,
        random: () => 0.5,
        backend: sim,
        scan: slowScan,
        check: sim.check,
        emit: (e) => events.push(e),
      },
      controller.signal,
    );
    await Bun.sleep(0);
    controller.abort();
    finishScan();
    expect(await result).toBe("stopped");
    expect(types(events)).toEqual(["stopped"]);
    expect(sim.playing).toEqual([]);
  });

  test("a stop while a solo game's card page loads ends the run", async () => {
    const sim = new SimSteam([game(1, 5, 3)]);
    const controller = new AbortController();
    const check = async (appId: number) => {
      controller.abort();
      return sim.check(appId);
    };
    const events: EngineEvent[] = [];
    const result = runEngine(
      DEFAULT_SETTINGS,
      {
        clock: sim,
        random: () => 0.5,
        backend: sim,
        scan: sim.scan,
        check,
        emit: (e) => events.push(e),
      },
      controller.signal,
    );
    expect(await result).toBe("stopped");
    expect(types(events).at(-1)).toBe("stopped");
    expect(events.filter((e) => e.type === "idling")).toHaveLength(1);
  });
});
