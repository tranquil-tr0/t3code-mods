"use strict";
// T3 Code mod loader entry.
//
// app.asar's boot.cjs is patched (tools/patch-asar.cjs) to require ~/.t3/mod-loader
// (a symlink to this directory). Mods themselves live in ~/.t3/mods. Install the mod hooks, then boot the stock app exactly like the
// original boot.cjs. A broken mod setup must never stop the app from starting.
const path = require("node:path");
const { app } = require("electron");

try {
  require("./host.cjs");
} catch (error) {
  console.error("[t3mods] mod host failed; starting T3 Code without mods", error);
}

const stockEntryDir = path.join(app.getAppPath(), "apps/desktop/dist-electron");
require(path.join(stockEntryDir, "compileCache.cjs"));
require(path.join(stockEntryDir, "main.cjs"));
