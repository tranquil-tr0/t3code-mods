"use strict";
// Mod host: discovers mods and installs the main-process, renderer and asset-patch hooks.
// Loaded by index.cjs before the stock app boots.

const fs = require("node:fs");
const path = require("node:path");
const electron = require("electron");

const { app, protocol, ipcMain, session } = electron;

const ASAR_PATH = app.getAppPath();
const MODS_DIR = process.env.T3MODS_DIR || path.join(require("node:os").homedir(), ".t3/mods");
const DESKTOP_ORIGIN = "t3code://app";
const STATE_DIR = path.join(process.env.XDG_STATE_HOME || path.join(require("node:os").homedir(), ".local/state"), "t3code-mods");
const LOG_FILE = path.join(STATE_DIR, "loader.log");

fs.mkdirSync(STATE_DIR, { recursive: true });
try {
  // Keep the log from growing forever; one session's worth is enough.
  fs.writeFileSync(LOG_FILE, "");
} catch {}

function log(level, ...parts) {
  const line = `${new Date().toISOString()} [${level}] ${parts.map((p) => (p instanceof Error ? p.stack : typeof p === "string" ? p : JSON.stringify(p))).join(" ")}\n`;
  try {
    fs.appendFileSync(LOG_FILE, line);
  } catch {}
  (level === "error" ? console.error : console.log)(`[t3mods] ${line.trimEnd()}`);
}

const stockPkg = JSON.parse(fs.readFileSync(path.join(ASAR_PATH, "package.json"), "utf8"));

// ---- discover mods ------------------------------------------------------------------------
function loadMods() {
  let entries = [];
  try {
    entries = fs.readdirSync(MODS_DIR, { withFileTypes: true });
  } catch (error) {
    log("error", `cannot read mods dir ${MODS_DIR}`, error);
    return [];
  }
  return entries
    .filter((e) => e.isDirectory() && !e.name.startsWith("_") && !e.name.startsWith("."))
    .filter((e) => !fs.existsSync(path.join(MODS_DIR, e.name, "disabled")))
    .map((e) => {
      const dir = path.join(MODS_DIR, e.name);
      const file = (name) => (fs.existsSync(path.join(dir, name)) ? path.join(dir, name) : null);
      return {
        name: e.name,
        dir,
        main: file("main.cjs"),
        renderer: file("renderer.js"),
        style: file("style.css"),
        patches: file("patches.cjs"),
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

const mods = loadMods();
log("info", `T3 Code ${stockPkg.version}; mods: ${mods.map((m) => m.name).join(", ") || "(none)"}`);

// ---- asset patches (string/regex replacements on the web client bundle) --------------------
/** @type {{mod: string, name: string, file: RegExp, find: RegExp | string, replace: any, hits: number}[]} */
const patches = [];
for (const mod of mods) {
  if (!mod.patches) continue;
  try {
    for (const p of require(mod.patches)) {
      patches.push({ mod: mod.name, hits: 0, ...p });
    }
  } catch (error) {
    log("error", `mod ${mod.name}: failed to load patches.cjs`, error);
  }
}

function patchSource(fileName, source) {
  let out = source;
  for (const patch of patches) {
    if (!patch.file.test(fileName)) continue;
    const before = out;
    out = out.replace(patch.find, patch.replace);
    if (out !== before) {
      patch.hits++;
      log("info", `patch ${patch.mod}/${patch.name} applied to ${fileName}`);
    }
  }
  return out;
}

async function maybePatchResponse(request, response) {
  if (patches.length === 0 || !response || response.status !== 200) return response;
  const fileName = path.posix.basename(new URL(request.url).pathname);
  if (!fileName.endsWith(".js") || !patches.some((p) => p.file.test(fileName))) return response;
  const source = await response.text();
  const headers = new Headers(response.headers);
  headers.delete("content-length");
  return new Response(patchSource(fileName, source), { status: response.status, statusText: response.statusText, headers });
}

// Every desktop asset is served through protocol.handle; wrap it so patches see the bytes.
const originalHandle = protocol.handle.bind(protocol);
protocol.handle = (scheme, handler) =>
  originalHandle(scheme, async (request) => maybePatchResponse(request, await handler(request)));

function reportUnappliedPatches(webContents) {
  const missing = patches.filter((p) => p.hits === 0).map((p) => `${p.mod}/${p.name}`);
  if (missing.length === 0) return;
  const message = `patches did not apply (T3 Code ${stockPkg.version} probably changed the code): ${missing.join(", ")}`;
  log("error", message);
  webContents.executeJavaScript(`console.warn(${JSON.stringify(`[t3mods] ${message}`)})`).catch(() => {});
}

// ---- main-process mods --------------------------------------------------------------------
const mainWindowListeners = [];
let mainWindow = null;

function makeApi(mod) {
  return {
    electron,
    app,
    name: mod.name,
    dir: mod.dir,
    asarPath: ASAR_PATH,
    log: (...parts) => log("info", `[${mod.name}]`, ...parts),
    error: (...parts) => log("error", `[${mod.name}]`, ...parts),
    /** Run `cb(window)` for the main T3 Code window (now, if it already exists). */
    onMainWindow(cb) {
      mainWindowListeners.push(cb);
      if (mainWindow && !mainWindow.isDestroyed()) cb(mainWindow);
    },
    /** Expose `fn` to this mod's renderer.js as `mod.invoke(channel, ...args)`. */
    handle(channel, fn) {
      ipcMain.handle(`t3mods:${mod.name}:${channel}`, (event, ...args) => {
        if (!event.senderFrame?.url.startsWith(DESKTOP_ORIGIN)) throw new Error("t3mods: rejected call from foreign origin");
        return fn(...args);
      });
    },
  };
}

for (const mod of mods) {
  if (!mod.main) continue;
  try {
    require(mod.main)(makeApi(mod));
  } catch (error) {
    log("error", `mod ${mod.name}: main.cjs threw`, error);
  }
}

// ---- renderer: bridge preload, CSS, scripts -----------------------------------------------
app.on("ready", () => {
  session.defaultSession.registerPreloadScript({
    type: "frame",
    id: "t3mods-bridge",
    filePath: path.join(__dirname, "preload.cjs"),
  });
});

function readOrNull(file) {
  try {
    return fs.readFileSync(file, "utf8");
  } catch (error) {
    log("error", `cannot read ${file}`, error);
    return null;
  }
}

function injectRenderer(webContents) {
  // Re-read from disk on every load, so Ctrl+R picks up edits without restarting the app.
  for (const mod of mods) {
    if (mod.style) {
      const css = readOrNull(mod.style);
      if (css) webContents.insertCSS(css).catch((error) => log("error", `mod ${mod.name}: insertCSS failed`, error));
    }
    if (mod.renderer) {
      const code = readOrNull(mod.renderer);
      if (!code) continue;
      const name = JSON.stringify(mod.name);
      const wrapped = `(() => {
  const mods = (globalThis.__t3mods ??= {});
  const mod = { name: ${name}, invoke: (channel, ...args) => window.t3modsBridge.invoke(${name}, channel, ...args) };
  try { (function (mod) {\n${code}\n}).call(globalThis, mod); }
  catch (error) { console.error("[t3mods] " + ${name} + " renderer.js threw", error); }
})();
//# sourceURL=t3mods://${mod.name}/renderer.js`;
      webContents.executeJavaScript(wrapped).catch((error) => log("error", `mod ${mod.name}: renderer.js failed`, error));
    }
  }
}

app.on("browser-window-created", (_event, window) => {
  const webContents = window.webContents;
  let isMain = false;
  webContents.on("dom-ready", () => {
    if (!webContents.getURL().startsWith(DESKTOP_ORIGIN)) return;
    injectRenderer(webContents);
    setTimeout(() => !webContents.isDestroyed() && reportUnappliedPatches(webContents), 15_000);
    // The main window is the one serving the app with <webview> enabled; aux windows and the
    // splash screen don't match.
    if (!isMain && webContents.getLastWebPreferences()?.webviewTag === true && !mainWindow) {
      isMain = true;
      log("info", `main window detected (id ${window.id})`);
      mainWindow = window;
      window.once("closed", () => {
        if (mainWindow === window) mainWindow = null;
      });
      for (const cb of mainWindowListeners) {
        try {
          cb(window);
        } catch (error) {
          log("error", "onMainWindow listener threw", error);
        }
      }
    }
  });
});

