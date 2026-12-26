import workerCode from "virtual:regex-worker";

let url: string | null = null;

/** Starts a worker that tries regular expressions (src/regex-worker.ts). It throws where there are no workers. */
export function startWorker(): Worker {
  url ??= URL.createObjectURL(new Blob([workerCode], { type: "text/javascript" }));
  return new Worker(url);
}

/** Lets go of the code of the worker, as when the plugin is turned off. */
export function releaseWorkerCode(): void {
  if (url !== null) {
    URL.revokeObjectURL(url);
    url = null;
  }
}
