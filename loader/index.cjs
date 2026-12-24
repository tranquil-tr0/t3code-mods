"use strict";
// Install the mod hooks, then boot the stock app exactly like the original boot.cjs.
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
