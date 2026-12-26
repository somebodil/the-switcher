// Runs the-switcher inside a real Obsidian (desktop) on a vault made for the test.
// usage: node e2e/desktop.mjs <work dir> <folder with main.js, manifest.json, styles.css> <Obsidian program> [cdp port]
import { spawn } from "node:child_process";
import { chmodSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [work, pluginDir, obsidian, port = "9371"] = process.argv.slice(2);
const isMac = process.platform === "darwin";
const isWindows = process.platform === "win32";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

rmSync(work, { recursive: true, force: true });
const vault = join(work, "vault");
const profile = join(work, "profile");
const PLUGIN = ".obsidian/plugins/the-switcher";
const write = (file, content) => {
  mkdirSync(join(vault, file, ".."), { recursive: true });
  writeFileSync(join(vault, file), content);
};
const read = (file) => readFileSync(join(vault, file), "utf8");

// More notes than are read at a time, and spread among them some that cannot be read
const locked = [10, 60, 110, 160].map((i) => join(vault, `Many/note ${i}.md`));
for (let i = 0; i < 200; i++) {
  write(`Many/note ${i}.md`, `Line one of ${i}\nneedle ${i}\n`);
}
write("Start.md", "start\n");
write("Projects/2026/📝 Memo.md", "---\naliases: [Reminder]\n---\nFirst\n  colour and Color\nlast colour\n");
write("Projects/people.md", "anna@example.com\nbob@test.com and carl@test.com\n");
write("Archive/old memo.md", "colour in the archive\n");
write("media/pic.png", Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64"));
write("windows.md", "\uFEFFfoo one\r\nfoo two\r\n");
write("slow.md", `${"word ".repeat(12)}end of a sentence that goes on.\n`);
write(`Slow/${"word ".repeat(12)}end of a name that goes on.md`, "word\n");
write(".obsidian/community-plugins.json", JSON.stringify(["the-switcher"]));
for (const file of ["main.js", "manifest.json", "styles.css"]) {
  write(`${PLUGIN}/${file}`, readFileSync(join(pluginDir, file)));
}
for (const file of locked) {
  chmodSync(file, 0o000);
}
mkdirSync(profile, { recursive: true });
writeFileSync(join(profile, "obsidian.json"), JSON.stringify({ vaults: { e2e0000000000003: { path: vault, ts: Date.now(), open: true } }, updateDisabled: true }));

const app = spawn(obsidian, [`--user-data-dir=${profile}`, `--remote-debugging-port=${port}`, "--remote-allow-origins=*", "--disable-renderer-backgrounding", "--disable-background-timer-throttling", "--disable-backgrounding-occluded-windows", "--no-first-run"], { stdio: "ignore", detached: true });

async function connect() {
  for (let i = 0; i < 240; i++) {
    const list = await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json(), () => []);
    const target = list.find((t) => t.type === "page" && t.url.startsWith("app://obsidian.md/index.html"));
    if (target?.webSocketDebuggerUrl) {
      const ws = new WebSocket(target.webSocketDebuggerUrl);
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
          const { result, exceptionDetails } = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
          if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? JSON.stringify(exceptionDetails));
          return result.value;
        },
      };
    }
    await sleep(250);
  }
  throw new Error("Obsidian did not open the vault");
}

const failures = [];
const check = (what, ok, detail) => {
  console.log(ok ? "ok  " : "FAIL", what, ok ? "" : JSON.stringify(detail));
  if (!ok) failures.push(what);
};

let page;
try {
  page = await connect();
  const ready = () => page.eval(`(async () => {
    window.sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    while (typeof app === "undefined" || !app.workspace || !app.vault) await sleep(50);
    await new Promise((r) => app.workspace.onLayoutReady(r));
    return true;
  })()`);
  // Obsidian can load its page a second time as it starts, which ends what runs in the first one
  await ready().catch(() => sleep(1000).then(ready));
  await page.send("Emulation.setFocusEmulationEnabled", { enabled: true });
  await page.eval(`(async () => {
    for (let i = 0; i < 30; i++) {
      const trust = [...document.querySelectorAll(".modal-container button")].find((b) => b.textContent === "Trust author and enable plugins");
      if (trust) { trust.click(); await sleep(500); break; }
      await sleep(100);
    }
    document.querySelectorAll(".modal-container .modal-close-button").forEach((b) => b.click());
    await app.plugins.setEnable(true);
    await app.plugins.loadManifests();
    if (!app.plugins.plugins["the-switcher"]) await app.plugins.enablePlugin("the-switcher");

    // What the tests do in a dialog, and what they see there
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
      close() { while (t.el(".prompt-input")) t.key("Escape"); },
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
      selected: () => [...document.querySelectorAll(".the-switcher .suggestion-item")].findIndex((el) => el.hasClass("is-selected")),
      notices: () => [...document.querySelectorAll(".notice")].map((el) => el.textContent),
      active: () => app.workspace.getActiveFile()?.path,
      tabs: () => { let n = 0; app.workspace.iterateRootLeaves(() => { n++; }); return n; },
    };
    // Out of the way of whoever uses the computer
    try { window.electron?.remote?.getCurrentWindow().minimize(); } catch { /* it stays */ }
    return true;
  })()`);
  console.log("Obsidian", await page.eval(`navigator.userAgent.match(/obsidian\\/([\\d.]+)/i)?.[1]`), await page.eval(`document.title`));
  const run = (body) => page.eval(`(async () => { ${body} })()`);

  // Go to file
  // Obsidian reads the properties of the notes, and with them the aliases, a while after it opened the vault
  await run(`await t.until(() => app.metadataCache.getCache("Projects/2026/📝 Memo.md")?.frontmatter, 30000); await app.workspace.openLinkText("Start.md", "", false)`);
  let seen = await run(`await t.open("go-to-file"); await t.type("memo"); return { rows: t.rows(), count: t.count(), hit: t.el(".the-switcher-hit")?.textContent };`);
  check("Go to file finds a name past its emoji first, with its whole path", seen.rows[0] === "📝 MemoProjects/2026/" && seen.count === "2 / 2" && seen.hit === "Memo", seen);
  seen = await run(`await t.type("remind"); return t.rows();`);
  check("a file is found by an alias, which is shown", seen.length === 1 && seen[0].endsWith("Reminder"), seen);
  seen = await run(`await t.type("start"); return t.rows();`);
  check("the active file is left out", seen.length === 0, seen);
  seen = await run(`await t.type("png"); return t.rows();`);
  check("a file is found by its extension", seen.length === 1 && seen[0].startsWith("pic.png"), seen);
  seen = await run(`await t.type("memo"); t.key("e", { mod: true }); const inExclude = document.activeElement.hasClass("the-switcher-exclude"); await t.type("^Archive/, *.png", ".the-switcher-exclude"); return { inExclude, rows: t.rows(), red: t.el(".the-switcher-exclude").hasClass("is-invalid") };`);
  check("the exclude input hides paths, and is red while a pattern is not valid", seen.inExclude && seen.rows.length === 1 && seen.red, seen);
  // Enough ways to match the long name for hours, so it is found out only by a worker that is stopped
  seen = await run(`
    let longest = 0, last = performance.now(), on = true;
    (async () => { while (on) { await sleep(10); const now = performance.now(); longest = Math.max(longest, now - last); last = now; } })();
    const exclude = t.el(".the-switcher-exclude");
    await t.type("^Archive/, ^Slow/(\\\\w+\\\\s?)+$", ".the-switcher-exclude");
    const red = await t.until(() => exclude.hasClass("is-invalid"));
    on = false;
    const slow = { red, title: exclude.title, rows: t.rows() };
    await t.open("go-to-file");
    const again = t.el(".the-switcher-exclude").hasClass("is-invalid");
    await t.type("memo");
    await t.type("^Archive/", ".the-switcher-exclude");
    const fixed = { red: t.el(".the-switcher-exclude").hasClass("is-invalid"), rows: t.rows() };
    await t.type("^Archive/, *.png", ".the-switcher-exclude");
    return { slow, again, fixed, longest };`);
  check("a pattern of the exclude input that takes too long is left out, and holds nothing up", seen.slow.red && seen.slow.title.includes("too long") && seen.slow.rows.length === 1 && seen.again && !seen.fixed.red && seen.fixed.rows.length === 1 && seen.longest < 1000, seen);
  seen = await run(`t.key("s", { mod: true }); const inQuery = document.activeElement.hasClass("prompt-input"); const tabs = t.tabs(); t.key("Enter"); await t.until(() => t.active() !== "Start.md"); return { inQuery, active: t.active(), more: t.tabs() - tabs };`);
  check("Enter opens in the current tab", seen.inQuery && seen.active === "Projects/2026/📝 Memo.md" && seen.more === 0, seen);
  await sleep(300);
  check("what was typed into the exclude input is saved", JSON.parse(read(`${PLUGIN}/data.json`)).fileExclude === "^Archive/, *.png", read(`${PLUGIN}/data.json`));
  seen = await run(`const tabs = t.tabs(); for (let i = 0; i < 2; i++) { await t.open("go-to-file"); await t.type("people"); t.key("Enter", { mod: true }); await sleep(500); await app.workspace.setActiveLeaf(app.workspace.getLeavesOfType("markdown").find((l) => l.view.file.path.includes("Memo")), { focus: true }); } return t.tabs() - tabs;`);
  check("Mod+Enter opens in a new tab, and a file that has a tab gets no second one", seen === 1, seen);
  writeFileSync(join(vault, PLUGIN, "data.json"), JSON.stringify({ fileExclude: "", textExclude: "^Many/" }));
  seen = await run(`await t.until(() => app.plugins.plugins["the-switcher"].data.textExclude !== "", 5000); await t.open("go-to-file"); const file = t.el(".the-switcher-exclude").value; await t.open("find-in-files"); return [file, t.el(".the-switcher-exclude").value];`);
  check("a change of data.json from outside is taken in", seen[0] === "" && seen[1] === "^Many/", seen);

  // Find in files
  seen = await run(`await t.type("needle"); const hidden = t.count(); await t.type("", ".the-switcher-exclude"); return { hidden, count: t.count(), rows: t.rows().length };`);
  const readable = isWindows ? 200 : 200 - locked.length;
  check("every line of every note is found, also when some notes cannot be read", seen.hidden === "0 / 0" && seen.count === `50 / ${readable}` && seen.rows === 50, seen);
  seen = await run(`await t.type("colour"); t.key("ArrowDown"); await sleep(200); return { rows: t.rows(), preview: t.el(".the-switcher-preview-path")?.textContent, line: t.el(".the-switcher-preview-line.is-match")?.textContent, marks: document.querySelectorAll(".the-switcher-preview .the-switcher-hit").length };`);
  check("the lines come by the name of the note, and the preview follows the selection", seen.rows.join("|") === "colour and Color📝 Memo:5|last colour📝 Memo:6|colour in the archiveold memo:1" && seen.preview.endsWith("Memo.md") && seen.line === "6last colour" && seen.marks === 2, seen);
  seen = await run(`t.key("Enter"); await t.until(() => !t.el(".prompt-input")); await sleep(400); const { editor } = app.workspace.activeEditor; return [t.active(), editor.getSelection(), editor.getCursor("from").line];`);
  check("a result opens at its line, with the text selected", seen[0].endsWith("Memo.md") && seen[1] === "colour" && seen[2] === 5, seen);
  seen = await run(`const { editor } = app.workspace.activeEditor; editor.replaceSelection("unsavedword"); await t.open("find-in-files"); await t.type("unsavedword"); const rows = t.rows(); t.close(); editor.undo(); await sleep(2500); return rows;`);
  check("what is typed and not saved yet is found", seen.length === 1, seen);
  seen = await run(`await t.open("find-in-files"); await t.type("color"); const any = t.rows().length; t.key("c", { alt: true }); await t.settled(); const exact = t.rows().length; t.key("c", { alt: true }); t.key("r", { alt: true }); await t.type("colou?r"); const regex = t.rows().length; await t.type("(\\\\w+"); return { any, exact, regex, red: t.el(".prompt-input").hasClass("is-invalid"), says: t.el(".suggestion-empty")?.textContent };`);
  check("match case and regular expressions are switched by their keys, and a pattern that is not valid is told", seen.any === 1 && seen.exact === 0 && seen.regex === 3 && seen.red && seen.says.startsWith("Not a valid regular expression"), seen);
  seen = await run(`
    let longest = 0, last = performance.now(), on = true;
    (async () => { while (on) { await sleep(10); const now = performance.now(); longest = Math.max(longest, now - last); last = now; } })();
    await t.type("(\\\\w+\\\\s?)+$");
    await t.until(() => /takes too long/.test(t.el(".suggestion-empty")?.textContent ?? ""), 15000);
    on = false;
    return { says: t.el(".suggestion-empty")?.textContent, longest };`);
  check("a pattern that takes too long is told, and holds nothing up", seen.says?.includes("takes too long in “slow”") && seen.longest < 1000, seen);

  // Replace in files
  seen = await run(`await t.type("(\\\\w+)@(\\\\w+)\\\\.com"); t.key("r", { mod: true }); const inReplace = document.activeElement.hasClass("the-switcher-replace-input"); await t.type("\\\\U\\\\2\\\\E: \\\\1", ".the-switcher-replace-input"); return { inReplace, rows: t.rows(), old: t.el(".the-switcher-old")?.textContent, put: t.el(".the-switcher-new")?.textContent };`);
  check("a result shows its line as it will be", seen.inReplace && seen.rows.length === 2 && seen.old === "anna@example.com" && seen.put === "EXAMPLE: anna", seen);
  seen = await run(`t.key("Enter", { alt: true }); await t.until(() => t.rows().length === 1); await sleep(200); return { rows: t.rows().length, notices: t.notices(), disk: await app.vault.adapter.read("Projects/people.md") };`);
  check("Alt+Enter replaces in the selected line only", seen.rows === 1 && seen.disk === "EXAMPLE: anna\nbob@test.com and carl@test.com\n" && seen.notices.some((n) => n.startsWith("Replaced 1 match in people")), seen);
  seen = await run(`document.querySelector(".the-switcher-undo").click(); await t.until(() => t.rows().length === 2); return { rows: t.rows().length, disk: await app.vault.adapter.read("Projects/people.md") };`);
  check("Undo puts the note back", seen.rows === 2 && seen.disk.startsWith("anna@example.com\n"), seen);
  seen = await run(`t.key("r", { alt: true }); await t.type("needle"); await t.type("pin & $1", ".the-switcher-replace-input"); t.key("Enter", { mod: true, alt: true }); const asked = await t.until(() => [...document.querySelectorAll(".modal")].find((m) => !m.hasClass("the-switcher"))); const question = asked.querySelector("p").textContent; asked.querySelector(".mod-cta").click(); await t.until(() => t.notices().some((n) => n.startsWith("Replaced ${readable} "))); await t.settled(); return { question, count: t.count(), first: await app.vault.adapter.read("Many/note 0.md"), last: await app.vault.adapter.read("Many/note 199.md") };`);
  check("Replace all asks, and replaces in every note, the text as it is typed", seen.question === `Replace ${readable} matches of “needle” with “pin & $1” in ${readable} notes?` && seen.first.endsWith("pin & $1 0\n") && seen.last.endsWith("pin & $1 199\n") && seen.count === "0 / 0", seen);
  seen = await run(`const undo = [...document.querySelectorAll(".the-switcher-undo")].pop(); undo.click(); await t.until(() => t.notices().some((n) => n.startsWith("Put back ${readable} notes"))); await t.settled(); return { count: t.count(), last: await app.vault.adapter.read("Many/note 199.md") };`);
  check("Undo puts all of them back", seen.count === `50 / ${readable}` && seen.last === "Line one of 199\nneedle 199\n", seen);
  seen = await run(`
    const exclude = t.el(".the-switcher-exclude");
    exclude.value = "^Many/, ^Slow/(\\\\w+\\\\s?)+$";
    exclude.dispatchEvent(new Event("input"));
    t.key("Enter", { alt: true });
    t.key("Enter", { mod: true, alt: true });
    await sleep(500);
    const asked = [...document.querySelectorAll(".modal")].some((m) => !m.hasClass("the-switcher"));
    const first = await app.vault.adapter.read("Many/note 0.md");
    await t.until(() => exclude.hasClass("is-invalid"));
    await t.settled();
    const count = t.count();
    await t.type("", ".the-switcher-exclude");
    return { asked, first, count, after: t.count() };`);
  check("nothing is replaced until it is known which notes are hidden", !seen.asked && seen.first === "Line one of 0\nneedle 0\n" && seen.count === "0 / 0" && seen.after === `50 / ${readable}`, seen);
  await run(`await t.type("foo"); await t.type("bar", ".the-switcher-replace-input"); t.key("Enter", { alt: true }); await t.until(() => t.rows().length === 1); await sleep(300);`);
  check("a note keeps its byte order mark and its line breaks", read("windows.md") === "\uFEFFbar one\r\nfoo two\r\n", read("windows.md"));

  // The size
  seen = await run(`
    const drag = (el, dx, dy) => { const at = el.getBoundingClientRect(); const x = at.left + at.width / 2, y = at.top + at.height / 2; el.setPointerCapture = () => {}; const fire = (type, px, py) => el.dispatchEvent(new PointerEvent(type, { pointerId: 1, button: 0, clientX: px, clientY: py, bubbles: true, cancelable: true })); fire("pointerdown", x, y); fire("pointermove", x + dx, y + dy); fire("pointerup", x + dx, y + dy); };
    const width = () => Math.round(t.el(".prompt-input").closest(".the-switcher").getBoundingClientRect().width);
    const before = width();
    drag(t.el(".the-switcher-resize.mod-right"), -60, 0);
    const after = width();
    await t.open("find-in-files");
    const kept = width();
    t.el(".the-switcher-resize.mod-right").dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    const reset = width();
    t.close();
    return { before, after, kept, reset };`);
  check("a side that is dragged changes the width, which stays, until a double click", seen.after === seen.before - 120 && seen.kept === seen.after && seen.reset === seen.before, seen);

  seen = await run(`await app.plugins.disablePlugin("the-switcher"); return Object.keys(app.commands.commands).filter((id) => id.startsWith("the-switcher:"));`);
  check("turned off, no command stays", seen.length === 0, seen);
} catch (error) {
  failures.push(String(error));
  console.log("ERROR", error);
} finally {
  page?.close();
  const stop = (signal) => {
    try {
      if (isWindows) app.kill(signal);
      else process.kill(-app.pid, signal);
    } catch {
      // It ended already
    }
  };
  stop("SIGTERM");
  await sleep(2000);
  stop("SIGKILL");
  for (const file of locked) {
    chmodSync(file, 0o644);
  }
}
console.log(failures.length === 0 ? "ALL OK" : `FAILED: ${failures.join("; ")}`);
process.exit(failures.length === 0 ? 0 : 1);
