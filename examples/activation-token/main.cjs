"use strict";
// TEMPORARY MOD, see README.md: delete it once T3 Code passes activation tokens itself.
const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const [launch] = require("./server-patches.cjs");

const SERVER_DIST = path.join("apps", "server", "dist");
const SERVER_ENTRY = path.join(SERVER_DIST, "bin.mjs");
const SERVER_HOOK = path.join(__dirname, "server-hook.cjs");

async function launchCodeFound(asarPath) {
  const dist = path.join(asarPath, SERVER_DIST);
  const files = (await fs.promises.readdir(dist)).filter((file) => launch.file.test(file));
  const sources = await Promise.all(files.map((file) => fs.promises.readFile(path.join(dist, file), "utf8")));
  return sources.some((source) => launch.find.test(source));
}

module.exports = (api) => {
  const stockSpawn = childProcess.spawn;
  let hooked = false;
  childProcess.spawn = function (command, args, ...rest) {
    if (Array.isArray(args) && args.includes("--bootstrap-fd") && args.some((arg) => String(arg).endsWith(SERVER_ENTRY))) {
      args = ["--require", SERVER_HOOK, ...args];
      if (!hooked) api.log("TEMPORARY mod active, see its README.md; server start hooked");
      hooked = true;
    }
    return stockSpawn.call(this, command, args, ...rest);
  };
  api.onMainWindow(() => {
    setTimeout(async () => {
      const found = await launchCodeFound(api.asarPath).catch((error) => (api.error(error), false));
      if (!hooked || !found) {
        api.error(`launched apps won't get an activation token: ${hooked ? "launch code not found" : "server start not seen"}`);
      }
    }, 15_000);
  });
};
