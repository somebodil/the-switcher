import type { PathsMessage, PathsReply } from "./regex-worker.ts";
import { hitsOf } from "./search/exclude.ts";

/** What the patterns of an exclude input hide */
export interface Excluded {
  hidden: ReadonlySet<string>;
  /** True if a pattern takes too long, or fails, on a path. It hides nothing then, as one that is not valid. */
  hasSlow: boolean;
}

/** What is known of a pattern */
interface Tried {
  /** The paths it was tried on */
  paths: Set<string>;
  /** Those of them that it matches */
  hidden: Set<string>;
  isSlow: boolean;
}

/** A pattern that the worker is to try */
interface Asked {
  pattern: RegExp;
  paths: string[];
  /** Called with the places of the paths that it matches, or null if it takes too long or fails */
  onAnswer: (hits: number[] | null) => void;
}

/** How long a pattern may take on all paths. Paths are short, so one that takes longer is one that does not end. */
const LIMIT_MS = 1_000;
/** How long the worker may take to start. After that the patterns are tried without it. */
const START_MS = 10_000;
/**
 * How long an answer that came in time may wait to be read. While the window
 * was held up, the end of the time and the answer come at once, in any order.
 */
const GRACE_MS = 200;

function keyOf(pattern: RegExp): string {
  return `${pattern.flags}/${pattern.source}`;
}

/**
 * Finds out which paths the patterns of an exclude input hide, without
 * holding up Obsidian: a worker tries them, and is stopped when a pattern
 * takes too long. What it found is kept, so a dialog that is opened again
 * knows it at once.
 */
export class ExcludeGuard {
  private readonly start: () => Worker;
  private readonly tried = new Map<string, Tried>();
  private worker: Worker | null = null;
  /** True once the worker failed. The patterns are tried in the window from then on. */
  private isUnavailable = false;
  private timer: number | null = null;
  /** What the worker is trying */
  private asked: Asked | null = null;

  constructor(start: () => Worker) {
    this.start = start;
  }

  /**
   * Finds out what the patterns hide. A check that is going on is dropped,
   * and its onDone is not called.
   *
   * @param onDone called before this returns if all of it is known already
   */
  check(patterns: readonly RegExp[], paths: readonly string[], onDone: (excluded: Excluded) => void): void {
    if (this.asked !== null) {
      // The pattern of before may hold up the worker
      this.stop();
    }
    const keys = new Set(patterns.map(keyOf));
    for (const key of this.tried.keys()) {
      if (!keys.has(key)) {
        this.tried.delete(key);
      }
    }
    this.checkFrom(0, patterns, paths, onDone);
  }

  /** Stops the check that is going on and the worker, as when the dialog closes. What is known is kept. */
  stop(): void {
    this.asked = null;
    this.clearTimer();
    this.worker?.terminate();
    this.worker = null;
  }

  /** Tries the patterns one after the other, from the given place on. */
  private checkFrom(
    place: number,
    patterns: readonly RegExp[],
    paths: readonly string[],
    onDone: (excluded: Excluded) => void,
  ): void {
    for (let i = place; i < patterns.length; i++) {
      const pattern = patterns[i];
      const tried = this.triedOf(pattern);
      const todo = tried.isSlow ? [] : paths.filter((path) => !tried.paths.has(path));
      if (todo.length === 0) {
        continue;
      }
      const onAnswer = (hits: number[] | null): void => {
        keep(tried, todo, hits);
        this.checkFrom(i + 1, patterns, paths, onDone);
      };
      if (this.ask({ pattern, paths: todo, onAnswer })) {
        return;
      }
      keep(tried, todo, hitsOf(pattern, todo));
    }
    const all = patterns.map((pattern) => this.triedOf(pattern));
    onDone({
      hidden: new Set(all.flatMap(({ hidden, isSlow }) => (isSlow ? [] : [...hidden]))),
      hasSlow: all.some(({ isSlow }) => isSlow),
    });
  }

  private triedOf(pattern: RegExp): Tried {
    const key = keyOf(pattern);
    let tried = this.tried.get(key);
    if (tried === undefined) {
      tried = { paths: new Set(), hidden: new Set(), isSlow: false };
      this.tried.set(key, tried);
    }
    return tried;
  }

  /**
   * Has the worker try a pattern.
   *
   * @returns false if there is no worker to ask
   */
  private ask(asked: Asked): boolean {
    if (this.isUnavailable) {
      return false;
    }
    try {
      this.worker ??= this.startWorker();
      this.worker.postMessage({ kind: "paths", pattern: asked.pattern, paths: asked.paths } satisfies PathsMessage);
    } catch (error: unknown) {
      this.giveUp(error);
      return false;
    }
    this.asked = asked;
    this.setTimer(START_MS, () => this.giveUp("it did not start"));
    return true;
  }

  private startWorker(): Worker {
    const worker = this.start();
    worker.onmessage = (event: MessageEvent<PathsReply>) => {
      if (this.worker === worker) {
        this.onMessage(event.data);
      }
    };
    worker.onerror = (event) => {
      event.preventDefault();
      if (this.worker === worker) {
        this.giveUp(event.message);
      }
    };
    return worker;
  }

  private onMessage(reply: PathsReply): void {
    const { asked } = this;
    if (reply.kind === "started") {
      this.setTimer(LIMIT_MS, () => {
        this.stop();
        asked?.onAnswer(null);
      });
    } else {
      this.asked = null;
      this.clearTimer();
      asked?.onAnswer(reply.hits);
    }
  }

  /** Tries the patterns without the worker from now on, as it failed. The one that it was asked for is the first. */
  private giveUp(reason: unknown): void {
    console.warn("the-switcher: the patterns of the exclude input are tried without a worker, as it failed", reason);
    const { asked } = this;
    this.isUnavailable = true;
    this.stop();
    asked?.onAnswer(hitsOf(asked.pattern, asked.paths));
  }

  private setTimer(ms: number, onEnd: () => void): void {
    this.clearTimer();
    this.timer = window.setTimeout(() => {
      this.timer = window.setTimeout(onEnd, GRACE_MS);
    }, ms);
  }

  private clearTimer(): void {
    if (this.timer !== null) {
      window.clearTimeout(this.timer);
      this.timer = null;
    }
  }
}

/** Notes how a pattern came out on paths. */
function keep(tried: Tried, paths: readonly string[], hits: number[] | null): void {
  if (hits === null) {
    tried.isSlow = true;
    return;
  }
  for (const path of paths) {
    tried.paths.add(path);
  }
  for (const hit of hits) {
    tried.hidden.add(paths[hit]);
  }
}
