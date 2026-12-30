// Runs the-switcher inside Obsidian on an Android emulator or device, on a vault made for the test.
// usage: node e2e/mobile.mjs <work dir> <folder with main.js, manifest.json, styles.css> [vault name]
// The device is the one that `adb` works with, or the one of ANDROID_SERIAL. Obsidian is installed there, and may use all files.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { checks, connect, dialogTools, sleep } from "./page.mjs";

const [work, pluginDir, vaultName = "the-switcher-test"] = process.argv.slice(2);
const PORT = 9372;
const onDevice = `/storage/emulated/0/Documents/${vaultName}`;
const adb = (...args) => execFileSync("adb", args, { encoding: "utf8" });

rmSync(work, { recursive: true, force: true });
const write = (file, content) => {
  const path = join(work, vaultName, file);
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, content);
};
write("Start.md", "start\n");
write("Projects/people.md", "needle one\nneedle two\n");
write("Projects/others.md", "needle three\n");
write(".obsidian/community-plugins.json", JSON.stringify(["the-switcher"]));
for (const file of ["main.js", "manifest.json", "styles.css"]) {
  write(`.obsidian/plugins/the-switcher/${file}`, readFileSync(join(pluginDir, file)));
}
adb("shell", "rm", "-rf", onDevice);
adb("push", join(work, vaultName), "/storage/emulated/0/Documents/");

const { failures, check } = checks();
let page;
/** Which vaults the app knew, and which was open, to leave it as it was */
let before;
const open = async () => {
  const pid = adb("shell", "pidof", "md.obsidian").trim().split(/\s+/)[0];
  adb("forward", `tcp:${PORT}`, `localabstract:webview_devtools_remote_${pid}`);
  page = await connect(PORT, (target) => /localhost/.test(target.url));
};
try {
  adb("shell", "am", "start", "-n", "md.obsidian/.MainActivity");
  await sleep(5000);
  await open();
  // While the app starts, it writes the vault it opens over the one that is chosen here
  while (!(await page.eval(`(typeof app !== "undefined" && app.workspace?.layoutReady) || [...document.querySelectorAll("button")].some((b) => b.textContent.trim())`))) await sleep(500);
  before = await page.eval(`["mobile-external-vaults", "mobile-selected-vault", ${JSON.stringify("enable-plugin-" + onDevice)}].map((key) => [key, localStorage.getItem(key)])`);
  await page.eval(`(() => {
    const vaults = JSON.parse(localStorage.getItem("mobile-external-vaults") || "[]");
    const path = ${JSON.stringify(onDevice)};
    localStorage.setItem("mobile-external-vaults", JSON.stringify([...new Set([...vaults, path])]));
    localStorage.setItem("enable-plugin-" + path, "true");
    localStorage.setItem("mobile-selected-vault", path);
    setTimeout(() => location.reload(), 200);
  })()`);
  page.close();
  for (let i = 0; ; i++) {
    await sleep(2000);
    await open();
    if ((await page.eval(`typeof app !== "undefined" && app.workspace?.layoutReady ? app.vault.getName() : null`)) === vaultName) break;
    // A vault that was open when the app was stopped opens from a screen that asks first
    await page.eval(`[...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Open vault")?.click()`);
    if (i > 40) throw new Error("the vault did not open");
    page.close();
  }
  await page.eval(dialogTools(false));
  const run = (body) => page.eval(`(async () => { ${body} })()`);
  const device = await run(`
    await sleep(1500);
    document.querySelectorAll(".modal-container .modal-header-button").forEach((b) => b.click());
    await app.plugins.setEnable(true);
    await app.plugins.loadManifests();
    if (!app.plugins.plugins["the-switcher"]) await app.plugins.enablePlugin("the-switcher");
    await app.workspace.openLinkText("Start.md", "", false);
    return { phone: document.body.hasClass("is-phone"), agent: navigator.userAgent, width: innerWidth };`);
  console.log(device.phone ? "phone" : "tablet", device.width, device.agent);

  let seen = await run(`return app.workspace.leftRibbon.items.map((item) => item.title);`);
  check("the ribbon has the three commands", ["Go to file", "Find in files", "Replace in files"].every((title) => seen.includes(title)), seen);

  // Where the parts of a dialog are, from top to bottom
  const places = `(() => {
    const at = (selector) => { const el = t.el(selector); const box = el?.getBoundingClientRect(); return box && box.height > 0 ? Math.round(box.top) : null; };
    const box = t.el(".prompt-input").closest(".the-switcher").getBoundingClientRect();
    return { width: Math.round(box.width), window: innerWidth, bottom: Math.round(box.bottom), height: innerHeight, query: at(".prompt-input"), exclude: at(".the-switcher-exclude"), replace: at(".the-switcher-replace-input"), results: at(".prompt-results"), preview: at(".the-switcher-preview"), handles: document.querySelectorAll(".the-switcher-resize").length };
  })()`;
  seen = await run(`await t.open("go-to-file"); await t.type("people"); return { rows: t.rows(), ...${places} };`);
  check("Go to file finds a file, in a dialog that is not dragged", seen.rows.length === 1 && seen.handles === 0 && seen.width <= seen.window && (!device.phone || seen.width === seen.window), seen);
  seen = await run(`t.tap(0); await t.until(() => !t.el(".prompt-input")); await t.until(() => t.active() !== "Start.md"); return t.active();`);
  check("a tap opens the file", seen === "Projects/people.md", seen);

  seen = await run(`await t.open("replace-in-files"); await t.type("needle"); await t.type("pin", ".the-switcher-replace-input"); return { rows: t.rows(), ...${places} };`);
  check("Find in files has a preview on a tablet only", seen.rows.length === 3 && (seen.preview === null) === device.phone, seen);
  // Newer versions of Obsidian have the query of a phone under the results
  const isBelow = seen.query > seen.results;
  check(
    isBelow ? "the exclude input is above the query, and the replacement under it" : "the replacement and the exclude input are under the query",
    isBelow ? device.phone && seen.exclude < seen.query && seen.replace > seen.query : seen.query < seen.replace && seen.replace < seen.exclude,
    seen,
  );
  seen = await run(`
    const replace = [...document.querySelectorAll(".the-switcher-replace-button")][0];
    const left = [];
    for (let i = 2; i >= 1; i--) { replace.click(); await t.until(() => t.rows().length === i); await t.settled(); left.push(t.rows()[0]); }
    return { left, texts: [await app.vault.adapter.read("Projects/others.md"), await app.vault.adapter.read("Projects/people.md")] };`);
  check("Replace replaces in the first result, and then in the next one", seen.texts[0] === "pin three\n" && seen.texts[1] === "pin one\nneedle two\n", seen);
  seen = await run(`[...document.querySelectorAll(".the-switcher-undo")].pop().click(); await t.until(() => t.rows().length === 2); const rows = t.rows().length; t.close(); return { rows, text: await app.vault.adapter.read("Projects/people.md") };`);
  check("Undo puts the line back", seen.rows === 2 && seen.text === "needle one\nneedle two\n", seen);
} catch (error) {
  failures.push(String(error));
  console.log("ERROR", error);
} finally {
  await page?.eval(`for (const [key, value] of ${JSON.stringify(before ?? [])}) { if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value); }`).catch(() => {});
  page?.close();
  // The app writes what it keeps a moment later
  await sleep(2000);
  adb("shell", "am", "force-stop", "md.obsidian");
  adb("forward", "--remove", `tcp:${PORT}`);
  adb("shell", "rm", "-rf", onDevice);
}
console.log(failures.length === 0 ? "ALL OK" : `FAILED: ${failures.join("; ")}`);
process.exit(failures.length === 0 ? 0 : 1);
