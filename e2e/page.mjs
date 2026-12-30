// What the tests inside Obsidian share: the page of the app, through its debugging port, and what is done in a dialog.
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Connects to the page of Obsidian behind a port of this computer, once it is there. */
export async function connect(port, isPage) {
  for (let i = 0; i < 240; i++) {
    const list = await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json(), () => []);
    const target = list.find((t) => t.type === "page" && isPage(t));
    if (target?.webSocketDebuggerUrl) return attach(target.webSocketDebuggerUrl);
    await sleep(250);
  }
  throw new Error("Obsidian did not open the vault");
}

async function attach(url) {
  const ws = new WebSocket(url.replace("localhost", "127.0.0.1"));
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = reject;
  });
  let id = 0;
  const waiting = new Map();
  ws.onmessage = (event) => {
    const message = JSON.parse(event.data);
    waiting.get(message.id)?.(message);
    waiting.delete(message.id);
  };
  const send = async (method, params) => {
    const n = ++id;
    const answer = new Promise((r) => waiting.set(n, r));
    ws.send(JSON.stringify({ id: n, method, params }));
    const message = await answer;
    if (message.error) throw new Error(JSON.stringify(message.error));
    return message.result;
  };
  return {
    send,
    close: () => ws.close(),
    async eval(expression) {
      const ask = () => send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
      // Obsidian can load its page a second time as it starts, which ends what runs in the first one
      const { result, exceptionDetails } = await ask().catch(() => sleep(1000).then(ask));
      if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? JSON.stringify(exceptionDetails));
      return result.value;
    },
  };
}

/** Tells how each check came out, and keeps the ones that failed. */
export function checks() {
  const failures = [];
  const check = (what, ok, detail) => {
    console.log(ok ? "ok  " : "FAIL", what, ok ? "" : JSON.stringify(detail));
    if (!ok) failures.push(what);
  };
  return { failures, check };
}

/** Code for the page: what the tests do in a dialog, and what they see there. */
export const dialogTools = (isMac) => `(() => {
  window.sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  window.t = {
    el: (selector) => document.querySelector(".the-switcher " + selector),
    async until(test, ms = 10000) {
      const end = Date.now() + ms;
      while (Date.now() < end) {
        const value = await test();
        if (value) return value;
        await sleep(30);
      }
      return false;
    },
    // Obsidian puts dialogs into the window that last had the focus, which that of the test may never get
    takeFocus() { activeWindow = window; activeDocument = document; },
    async open(command) {
      t.close();
      t.takeFocus();
      app.commands.executeCommandById("the-switcher:" + command);
      await t.until(() => t.el(".prompt-input"));
      await t.settled();
    },
    // A phone has no Escape: there a tap beside the dialog closes it
    close() {
      const bg = t.el(".prompt-input")?.closest(".modal-container").querySelector(".modal-bg");
      if (document.body.hasClass("is-mobile")) bg?.click();
      else while (t.el(".prompt-input")) t.key("Escape");
    },
    count: () => t.el(".the-switcher-count")?.textContent,
    // Until the numbers stand still: every note was looked at
    async settled() {
      let last;
      for (let same = 0, i = 0; same < 4 && i < 300; i++) {
        const now = t.count() + t.rows().length + (t.el(".suggestion-empty")?.textContent ?? "");
        same = now === last && !/\\.\\.\\./.test(now) ? same + 1 : 0;
        last = now;
        await sleep(50);
      }
    },
    async type(text, selector = ".prompt-input") {
      const input = t.el(selector);
      input.focus();
      input.value = text;
      input.dispatchEvent(new Event("input"));
      await t.settled();
    },
    key(key, { mod = false, alt = false, repeat = false } = {}) {
      t.takeFocus();
      const el = document.activeElement ?? document.body;
      const code = key.length === 1 ? "Key" + key.toUpperCase() : key;
      el.dispatchEvent(new KeyboardEvent("keydown", { key, code, keyCode: key.length === 1 ? key.toUpperCase().charCodeAt(0) : 0, altKey: alt, metaKey: mod && ${isMac}, ctrlKey: mod && ${!isMac}, repeat, bubbles: true, cancelable: true }));
    },
    rows: () => [...document.querySelectorAll(".the-switcher .suggestion-item")].map((el) => el.textContent),
    tap: (index) => document.querySelectorAll(".the-switcher .suggestion-item")[index].click(),
    notices: () => [...document.querySelectorAll(".notice")].map((el) => el.textContent),
    active: () => app.workspace.getActiveFile()?.path,
    tabs: () => { let n = 0; app.workspace.iterateRootLeaves(() => { n++; }); return n; },
  };
  return true;
})()`;
