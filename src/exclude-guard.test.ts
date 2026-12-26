import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { type Excluded, ExcludeGuard } from "./exclude-guard.ts";
import type { PathsMessage, PathsReply } from "./regex-worker.ts";
import { hitsOf, parseExcludeRules } from "./search/exclude.ts";

const PATHS = ["Archive/old.md", "Notes/a.md", "Notes/b.png"];

/** A worker that answers when it is told to. It never answers for the pattern "slow". */
class FakeWorker {
  static all: FakeWorker[] = [];
  static answers = true;
  onmessage: ((event: { data: PathsReply }) => void) | null = null;
  onerror: ((event: { message: string; preventDefault: () => void }) => void) | null = null;
  asked: PathsMessage[] = [];
  isStopped = false;

  constructor() {
    FakeWorker.all.push(this);
  }

  postMessage(message: PathsMessage): void {
    this.asked.push(message);
    queueMicrotask(() => {
      if (!FakeWorker.answers) {
        return;
      }
      this.onmessage?.({ data: { kind: "started" } });
      if (message.pattern.source !== "slow") {
        this.onmessage?.({ data: { kind: "tried", hits: hitsOf(message.pattern, message.paths) } });
      }
    });
  }

  terminate(): void {
    this.isStopped = true;
  }
}

function makeGuard(): ExcludeGuard {
  return new ExcludeGuard(() => new FakeWorker() as unknown as Worker);
}

/** Lets the workers answer. */
async function settle(): Promise<void> {
  for (let i = 0; i < 20; i++) {
    await Promise.resolve();
  }
}

describe("ExcludeGuard", () => {
  let results: { hidden: string[]; hasSlow: boolean }[] = [];
  const note = ({ hidden, hasSlow }: Excluded): void => {
    results.push({ hidden: [...hidden].sort(), hasSlow });
  };
  const check = (guard: ExcludeGuard, input: string, paths = PATHS): void => {
    guard.check(parseExcludeRules(input).patterns, paths, note);
  };

  beforeEach(() => {
    results = [];
    FakeWorker.all = [];
    FakeWorker.answers = true;
    (globalThis as { window?: unknown }).window = globalThis;
    mock.timers.enable({ apis: ["setTimeout"] });
    mock.method(console, "warn", () => undefined);
  });
  afterEach(() => {
    mock.timers.reset();
    mock.restoreAll();
    delete (globalThis as { window?: unknown }).window;
  });

  it("tells at once, without a worker, when there is no pattern", () => {
    check(makeGuard(), "");
    assert.deepEqual(results, [{ hidden: [], hasSlow: false }]);
    assert.equal(FakeWorker.all.length, 0);
  });

  it("hides what one of the patterns matches", async () => {
    check(makeGuard(), "^archive/, \\.png$");
    assert.deepEqual(results, []);
    await settle();
    assert.deepEqual(results, [{ hidden: ["Archive/old.md", "Notes/b.png"], hasSlow: false }]);
  });

  it("knows at once what it found before, and has only new paths tried", async () => {
    const guard = makeGuard();
    check(guard, "^archive/");
    await settle();
    guard.stop();
    check(guard, "^archive/");
    assert.equal(results.length, 2);
    assert.equal(FakeWorker.all.length, 1);

    check(guard, "^archive/", [...PATHS, "Archive/new.md"]);
    assert.equal(results.length, 2);
    await settle();
    assert.deepEqual(results[2].hidden, ["Archive/new.md", "Archive/old.md"]);
    assert.deepEqual(FakeWorker.all[1].asked[0].paths, ["Archive/new.md"]);
  });

  it("leaves out a pattern that takes too long, stops the worker, and goes on with the others", async () => {
    const guard = makeGuard();
    check(guard, "slow, ^archive/");
    await settle();
    mock.timers.tick(999);
    await settle();
    assert.deepEqual(results, []);
    mock.timers.tick(1);
    mock.timers.tick(200);
    await settle();
    assert.deepEqual(results, [{ hidden: ["Archive/old.md"], hasSlow: true }]);
    assert.ok(FakeWorker.all[0].isStopped);

    // It is not waited for again
    check(guard, "slow, ^archive/");
    assert.deepEqual(results[1], { hidden: ["Archive/old.md"], hasSlow: true });
  });

  it("drops a check when another takes its place, and when it is stopped", async () => {
    const guard = makeGuard();
    check(guard, "slow");
    await settle();
    check(guard, "png");
    assert.ok(FakeWorker.all[0].isStopped);
    await settle();
    assert.deepEqual(results, [{ hidden: ["Notes/b.png"], hasSlow: false }]);
    check(guard, "slow");
    guard.stop();
    await settle();
    mock.timers.tick(20_000);
    mock.timers.tick(20_000);
    assert.equal(results.length, 1);
  });

  it("tries the patterns itself when there are no workers", () => {
    const guard = new ExcludeGuard(() => {
      throw new Error("no workers");
    });
    check(guard, "^archive/, png");
    assert.deepEqual(results, [{ hidden: ["Archive/old.md", "Notes/b.png"], hasSlow: false }]);
  });

  it("tries the patterns itself when the worker fails or does not start", async () => {
    let guard = makeGuard();
    FakeWorker.answers = false;
    check(guard, "^archive/, png");
    FakeWorker.all[0].onerror?.({ message: "blocked", preventDefault: () => undefined });
    assert.deepEqual(results, [{ hidden: ["Archive/old.md", "Notes/b.png"], hasSlow: false }]);

    guard = makeGuard();
    check(guard, "png");
    await settle();
    mock.timers.tick(10_000);
    mock.timers.tick(200);
    assert.deepEqual(results[1], { hidden: ["Notes/b.png"], hasSlow: false });
  });
});
