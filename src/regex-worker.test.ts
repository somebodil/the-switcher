import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import type { CheckMessage, PathsMessage, PathsReply, TextsMessage, WorkerMessage } from "./regex-worker.ts";

type Told = WorkerMessage | PathsReply;

/** What a worker has around it: the code of the worker takes its messages there, and tells what it has to tell. */
const scope: {
  onmessage: ((event: { data: TextsMessage | CheckMessage | PathsMessage }) => void) | null;
  postMessage: (message: Told) => void;
} = { onmessage: null, postMessage: (message) => told.push(message) };
let told: Told[] = [];

const send = (message: TextsMessage | CheckMessage | PathsMessage): void => {
  assert.ok(scope.onmessage);
  scope.onmessage({ data: message });
};
const check = (id: number, text: string, paths: string[], everyNote = false): void => {
  send({ kind: "check", id, query: { text, regex: true, matchCase: false }, paths, everyNote });
};

/** Waits until the worker told how a check came out. */
async function ended(id: number): Promise<Told> {
  const end = Date.now() + 20_000;
  for (;;) {
    const last = told.find((message) => "id" in message && message.id === id && message.kind !== "beat");
    if (last) {
      return last;
    }
    assert.ok(Date.now() < end, "the check comes to an end");
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

describe("the worker that tries regular expressions", () => {
  // The channel that the worker pauses with would keep the test from ending
  const channels: MessageChannel[] = [];
  const RealChannel = globalThis.MessageChannel;

  before(async () => {
    (globalThis as { self?: unknown }).self = scope;
    globalThis.MessageChannel = class extends RealChannel {
      constructor() {
        super();
        channels.push(this);
      }
    };
    await import("./regex-worker.ts");
  });
  after(() => {
    globalThis.MessageChannel = RealChannel;
    for (const { port1 } of channels) {
      port1.close();
    }
  });
  beforeEach(() => {
    told = [];
  });

  it("tells that it is done once every note was tried, also when one has no text", async () => {
    send({ kind: "texts", texts: [["a.md", "fox\nfox"], ["b.md", "dog"]] });
    check(1, "f.x", ["a.md", "gone.md", "b.md"]);
    assert.deepEqual(await ended(1), { kind: "done", id: 1 });
    assert.deepEqual(told[0], { kind: "beat", id: 1, checked: 0 });
  });

  it("tells of every note when asked to", async () => {
    check(2, "x", ["a.md", "b.md", "gone.md"], true);
    await ended(2);
    assert.deepEqual(
      told.map((message) => ("checked" in message ? message.checked : message.kind)),
      [0, 1, 2, "done"],
    );
  });

  it("tells which note takes too long, though each of its lines ends", async () => {
    // Each line takes some milliseconds, and there are far more than fit in a second
    send({ kind: "texts", texts: [["slow.md", `${"a".repeat(18)}!\n`.repeat(200_000)]] });
    check(3, "^(a+)+$", ["a.md", "slow.md", "b.md"]);
    assert.deepEqual(await ended(3), { kind: "slow", id: 3, checked: 1 });
    // It was heard of while it tried the note
    assert.ok(told.filter((message) => message.kind === "beat").length > 3);
  });

  it("drops a check for a newer one", async () => {
    const many = Array.from({ length: 400 }, (_, i): [string, string] => [`n${i}`, "word and word\n".repeat(20_000)]);
    send({ kind: "texts", texts: many });
    check(4, "w\\w+ and", many.map(([path]) => path));
    check(5, "fox", ["a.md"]);
    assert.deepEqual(await ended(5), { kind: "done", id: 5 });
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.ok(!told.some((message) => message.kind === "done" && message.id === 4));
  });

  it("tries many notes in parts, to the last one", async () => {
    const paths = Array.from({ length: 400 }, (_, i) => `n${i}`);
    check(6, "w\\w+ and", paths);
    assert.deepEqual(await ended(6), { kind: "done", id: 6 });
  });

  it("tells in which note a pattern fails, as it can on a long line", async () => {
    send({ kind: "texts", texts: [["long.md", "a".repeat(20_000_000)]] });
    check(7, "^(a|b)*$", ["a.md", "long.md"]);
    const { kind, checked, reason } = (await ended(7)) as Extract<WorkerMessage, { kind: "failed" }>;
    assert.deepEqual([kind, checked, reason], ["failed", 1, "Maximum call stack size exceeded"]);
  });

  it("tells of a pattern that is not valid", async () => {
    check(8, "(", ["a.md"]);
    assert.equal((await ended(8)).kind, "failed");
  });

  it("tells which paths a pattern matches", () => {
    send({ kind: "paths", pattern: /^a/i, paths: ["b/a", "A/b", "a"] });
    assert.deepEqual(told, [{ kind: "started" }, { kind: "tried", hits: [1, 2] }]);
  });
});
