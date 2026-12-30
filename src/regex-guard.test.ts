import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { type CheckResult, RegexGuard } from "./regex-guard.ts";
import type { CheckMessage, TextsMessage, WorkerMessage } from "./regex-worker.ts";
import type { TextQuery } from "./search/matcher.ts";
import { TextIndex } from "./search/text-index.ts";

const PATHS = ["a.md", "b.md", "c.md"];
const query = (text: string): TextQuery => ({ text, regex: true, matchCase: false });

/** A worker that tells what the test has it tell. */
class FakeWorker {
  static all: FakeWorker[] = [];
  onmessage: ((event: { data: WorkerMessage }) => void) | null = null;
  onerror: ((event: { message: string; preventDefault: () => void }) => void) | null = null;
  texts: TextsMessage[] = [];
  checks: CheckMessage[] = [];
  isStopped = false;

  constructor() {
    FakeWorker.all.push(this);
  }

  postMessage(message: TextsMessage | CheckMessage): void {
    if (message.kind === "texts") {
      this.texts.push(message);
    } else {
      this.checks.push(message);
    }
  }

  terminate(): void {
    this.isStopped = true;
  }

  tell(message: WorkerMessage): void {
    this.onmessage?.({ data: message });
  }

  /** The number of the check that it was asked for last */
  get id(): number {
    return this.checks.at(-1)?.id ?? assert.fail("no check");
  }
}

describe("RegexGuard", () => {
  let now = 0;
  let index: TextIndex;
  let guard: RegexGuard;
  let progress = 0;
  let warnings = 0;

  const check = (text: string, paths = PATHS): Promise<CheckResult> =>
    guard.check(query(text), paths, () => {
      progress++;
    });
  const checked = (text: string): string[] => PATHS.filter(guard.checkedFor(query(text)));
  const worker = (): FakeWorker => FakeWorker.all.at(-1) ?? assert.fail("no worker");
  /** Lets time go by in the steps in which the guard looks at the clock. */
  const pass = (ms: number): void => {
    for (let gone = 0; gone < ms; gone += 100) {
      now += 100;
      mock.timers.tick(100);
    }
  };

  beforeEach(() => {
    now = 0;
    progress = 0;
    warnings = 0;
    FakeWorker.all = [];
    (globalThis as { window?: unknown }).window = globalThis;
    mock.timers.enable({ apis: ["setTimeout"] });
    mock.method(performance, "now", () => now);
    mock.method(console, "warn", () => {
      warnings++;
    });
    index = new TextIndex();
    for (const path of PATHS) {
      index.set(path, `text of ${path}`);
    }
    guard = new RegexGuard(index, () => new FakeWorker() as unknown as Worker);
  });
  afterEach(() => {
    guard.stop();
    mock.timers.reset();
    mock.restoreAll();
    delete (globalThis as { window?: unknown }).window;
  });

  it("lets the notes be looked at as the worker is done with them", async () => {
    const result = check("x+");
    assert.deepEqual(worker().checks[0].paths, PATHS);
    assert.deepEqual(worker().texts[0].texts.map(([path]) => path), PATHS);
    assert.deepEqual(checked("x+"), []);
    worker().tell({ kind: "beat", id: worker().id, checked: 2 });
    assert.deepEqual(checked("x+"), ["a.md", "b.md"]);
    assert.equal(progress, 1);
    worker().tell({ kind: "done", id: worker().id });
    assert.deepEqual(await result, { kind: "fast" });
    assert.deepEqual(checked("x+"), PATHS);
    assert.deepEqual(checked("y"), []);
  });

  it("has only the notes that changed tried again, and sends only their texts", async () => {
    const first = check("x+");
    worker().tell({ kind: "done", id: worker().id });
    await first;
    assert.deepEqual(await check("x+"), { kind: "fast" });
    assert.equal(worker().checks.length, 1);

    index.set("b.md", "new");
    assert.deepEqual(checked("x+"), ["a.md", "c.md"]);
    void check("x+");
    assert.deepEqual(worker().checks[1].paths, ["b.md"]);
    assert.deepEqual(worker().texts[1].texts, [["b.md", "new"]]);
  });

  it("lets a note without a text be looked at", () => {
    assert.equal(guard.checkedFor(query("x"))("gone.md"), true);
  });

  it("tells which note takes too long, and in which one the pattern fails", async () => {
    const slow = check("x+");
    worker().tell({ kind: "slow", id: worker().id, checked: 1 });
    assert.deepEqual(await slow, { kind: "slow", path: "b.md" });
    const failed = check("y+");
    worker().tell({ kind: "failed", id: worker().id, checked: 2, reason: "too much" });
    assert.deepEqual(await failed, { kind: "failed", path: "c.md", reason: "too much" });
  });

  it("drops a check when another starts, and does not take what is told of the old one", async () => {
    const old = check("x+");
    const oldId = worker().id;
    void check("y+");
    assert.deepEqual(await old, { kind: "dropped" });
    worker().tell({ kind: "beat", id: oldId, checked: 3 });
    assert.deepEqual(checked("y+"), []);
  });

  it("stops a worker that is held up, and has the rest tried note by note to find out which one does it", async () => {
    const result = check("(x+)+$");
    const first = worker();
    first.tell({ kind: "beat", id: first.id, checked: 1 });
    pass(1_000);
    assert.equal(first.isStopped, false);
    pass(200);
    assert.equal(first.isStopped, true);

    const probe = worker();
    assert.notEqual(probe, first);
    assert.deepEqual([probe.checks[0].paths, probe.checks[0].everyNote], [["b.md", "c.md"], true]);
    probe.tell({ kind: "beat", id: probe.id, checked: 1 });
    // The search does not go on while the note is looked for
    assert.equal(progress, 1);
    pass(1_200);
    assert.deepEqual(await result, { kind: "slow", path: "c.md" });
    assert.equal(probe.isStopped, true);
  });

  it("tries a check with a new worker when the one before it holds the worker up", async () => {
    void check("(x+)+$");
    const held = worker();
    held.tell({ kind: "beat", id: held.id, checked: 0 });
    const result = check("x");
    pass(1_200);
    assert.equal(held.isStopped, true);
    assert.deepEqual([worker().checks[0].paths, worker().checks[0].everyNote], [PATHS, false]);
    worker().tell({ kind: "done", id: worker().id });
    assert.deepEqual(await result, { kind: "fast" });
  });

  it("stops the worker of a check that is dropped when there is nothing to try", async () => {
    const first = check("x");
    worker().tell({ kind: "done", id: worker().id });
    await first;
    index.set("d.md", "text");
    void check("x", ["d.md"]);
    assert.deepEqual(await check("x"), { kind: "fast" });
    assert.equal(worker().isStopped, true);
  });

  it("does not count the time in which the window was held up", () => {
    void check("x");
    worker().tell({ kind: "beat", id: worker().id, checked: 0 });
    now += 5_000;
    mock.timers.tick(100);
    assert.equal(worker().isStopped, false);
  });

  it("gives the worker time to read many texts before it takes it as held up", () => {
    // Read at 10,000 characters a millisecond at the least: two seconds more
    index.set("a.md", "x".repeat(20_000_000));
    void check("x");
    pass(2_900);
    assert.equal(worker().isStopped, false);
    pass(300);
    assert.equal(FakeWorker.all[0].isStopped, true);
  });

  it("lets the search go on without it once the worker fails, or cannot be started", async () => {
    const result = check("x");
    worker().onerror?.({ message: "blocked", preventDefault: () => undefined });
    assert.deepEqual(await result, { kind: "fast" });
    assert.deepEqual(checked("x"), PATHS);
    assert.deepEqual(await check("y"), { kind: "fast" });
    assert.equal(FakeWorker.all.length, 1);

    guard = new RegexGuard(index, () => {
      throw new Error("no workers");
    });
    assert.deepEqual(await check("x"), { kind: "fast" });
    assert.deepEqual(checked("x"), PATHS);
    assert.equal(warnings, 2);
  });

  it("keeps which notes are tried when it is stopped, and sends the texts again to the next worker", async () => {
    const first = check("x");
    worker().tell({ kind: "done", id: worker().id });
    await first;
    guard.stop();
    assert.equal(worker().isStopped, true);
    assert.deepEqual(checked("x"), PATHS);
    void check("y");
    assert.equal(FakeWorker.all.length, 2);
    assert.equal(worker().texts[0].texts.length, 3);
  });
});
