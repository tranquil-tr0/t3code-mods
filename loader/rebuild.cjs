"use strict";
const { spawn } = require("node:child_process");
const path = require("node:path");

const TOOL = path.join(__dirname, "../t3mods.mjs");

function buildEnv() {
  // T3's launcher points these at the libraries bundled with T3, which other programs must not load.
  const { LD_LIBRARY_PATH, GSETTINGS_SCHEMA_DIR, ELECTRON_RUN_AS_NODE, ...env } = process.env;
  return env;
}

function runBuild() {
  return new Promise((resolve) => {
    const child = spawn("node", [TOOL, "build"], { env: buildEnv(), stdio: ["ignore", "pipe", "pipe"] });
    let errors = "";
    child.stdout.resume();
    child.stderr.setEncoding("utf8").on("data", (chunk) => (errors += chunk));
    child.once("error", (error) => resolve({ ok: false, message: `Cannot run node: ${error.message}` }));
    child.once("close", (code) => resolve({ ok: code === 0, message: errors.trim() }));
  });
}

let running = null;

/** Builds the stock UI with the user's mods. A second call while one is running waits for that one. */
exports.rebuild = () => (running ??= runBuild().finally(() => (running = null)));
