"use strict";
const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const [editor] = require("./server-patches.cjs");

const SERVER_DIST = path.join("apps", "server", "dist");
const SERVER_ENTRY = path.join(SERVER_DIST, "bin.mjs");
const SERVER_HOOK = path.join(__dirname, "server-hook.cjs");

/** T3's VS Code-style remote link → the ssh:// URL Winc takes. Throws if the format changed. */
function sshUrl(link) {
  // winc://vscode-remote/ssh-remote+<host>/<path>, then `:1:1` for a file or `?windowId=_blank` for a folder
  const match = /^winc:\/\/vscode-remote\/ssh-remote\+([^/?#]+)(\/[^?#]*)(?:\?windowId=_blank)?$/.exec(link);
  if (!match) throw new Error(`unrecognised remote link: ${link}`);
  let target = decodeURIComponent(match[1]);
  // T3 hex-encodes {hostName,user} as JSON when the host or user contains a "+".
  if (/^7b(?:[0-9a-f]{2})+7d$/.test(target)) {
    const { hostName, user } = JSON.parse(Buffer.from(target, "hex").toString("utf8"));
    target = user === undefined ? hostName : `${user}@${hostName}`;
  }
  const at = target.lastIndexOf("@");
  const user = at === -1 ? "" : `${encodeURIComponent(target.slice(0, at))}@`;
  const host = target.slice(at + 1);
  return `ssh://${user}${host.includes(":") ? `[${host}]` : host}${match[2]}`;
}

function wincInstalled() {
  return (process.env.PATH ?? "").split(path.delimiter).some((dir) => {
    try {
      fs.accessSync(path.join(dir, "winc"), fs.constants.X_OK);
      return true;
    } catch {
      return false;
    }
  });
}

async function serverTableFound(asarPath) {
  const dist = path.join(asarPath, SERVER_DIST);
  const files = (await fs.promises.readdir(dist)).filter((file) => editor.file.test(file));
  const sources = await Promise.all(files.map((file) => fs.promises.readFile(path.join(dist, file), "utf8")));
  return sources.some((source) => editor.find.test(source));
}

module.exports = (api) => {
  const stockSpawn = childProcess.spawn;
  let hooked = false;
  childProcess.spawn = function (command, args, ...rest) {
    if (Array.isArray(args) && args.includes("--bootstrap-fd") && args.some((arg) => String(arg).endsWith(SERVER_ENTRY))) {
      args = ["--require", SERVER_HOOK, ...args];
      if (!hooked) api.log("server start hooked");
      hooked = true;
    }
    return stockSpawn.call(this, command, args, ...rest);
  };
  api.onMainWindow(() => {
    setTimeout(async () => {
      const found = await serverTableFound(api.asarPath).catch((error) => (api.error(error), false));
      if (!hooked || !found) {
        api.error(`Winc won't be offered for local projects: ${hooked ? "server editor table not found" : "server start not seen"}`);
      }
    }, 15_000);
  });

  api.handle("remoteEditors", () => (wincInstalled() ? ["winc"] : []));
  api.handle("openRemote", (link) => {
    let url;
    try {
      url = sshUrl(link);
    } catch (error) {
      api.error(error);
      return false;
    }
    return new Promise((resolve) => {
      const child = stockSpawn("winc", [url], { detached: true, stdio: "ignore" });
      child.once("spawn", () => {
        child.unref();
        resolve(true);
      });
      child.once("error", (error) => {
        api.error("could not start winc", error);
        resolve(false);
      });
    });
  });
};
