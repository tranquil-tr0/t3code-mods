"use strict";
// Point T3 Code's entry stub (boot.cjs inside app.asar) at the user's mod loader.
//
// The new stub is padded to boot.cjs's exact byte length and written in place, so the asar
// needs no repacking. Asar integrity validation is off in this build (checked with
// @electron/fuses), so the stale per-file hash in the header is never checked.
//
// Run with the app's own runtime (no Node install needed; ELECTRON_NO_ASAR so fs sees the
// archive as a plain file):
//   ELECTRON_RUN_AS_NODE=1 ELECTRON_NO_ASAR=1 /opt/t3code-bin/t3code patch-asar.cjs [app.asar] [--check]
//
// The stub loads $HOME/.t3/mod-loader (a symlink to this repo's loader/). If that's
// missing, it boots the stock app. A boot.cjs carrying an older stub is re-patched.

const fs = require("node:fs");

// Must fit in the stock boot.cjs (103 bytes in 0.1.12), hence the terseness.
const STUB = 'var p=process.env.HOME+"/.t3/mod-loader";require(require("fs").existsSync(p)?p:"./main.cjs")';
const ENTRY = ["apps", "desktop", "dist-electron", "boot.cjs"];

const args = process.argv.slice(2);
const check = args.includes("--check");
const asarPath = args.find((a) => !a.startsWith("--")) ?? "/opt/t3code-bin/resources/app.asar";

const fd = fs.openSync(asarPath, check ? "r" : "r+");
try {
  const head = Buffer.alloc(8);
  fs.readSync(fd, head, 0, 8, 0);
  const headerPickleSize = head.readUInt32LE(4);
  const pickle = Buffer.alloc(headerPickleSize);
  fs.readSync(fd, pickle, 0, headerPickleSize, 8);
  const header = JSON.parse(pickle.toString("utf8", 8, 8 + pickle.readUInt32LE(4)));

  let entry = header;
  for (const part of ENTRY) entry = entry.files?.[part];
  if (!entry || entry.unpacked || typeof entry.offset !== "string") throw new Error(`${ENTRY.join("/")} not found as a packed file`);

  const position = 8 + headerPickleSize + Number(entry.offset);
  const current = Buffer.alloc(entry.size);
  fs.readSync(fd, current, 0, entry.size, position);
  const text = current.toString("utf8");

  if (text.startsWith(STUB)) {
    console.log(`t3code-mods: ${asarPath} already patched`);
    process.exit(0);
  }
  if (!text.includes('"./main.cjs"')) throw new Error(`unexpected boot.cjs contents; not patching:\n${text}`);
  if (Buffer.byteLength(STUB) > entry.size) throw new Error(`stub (${Buffer.byteLength(STUB)} B) longer than boot.cjs (${entry.size} B)`);
  if (check) {
    console.log(`t3code-mods: ${asarPath} not patched (patchable)`);
    process.exit(1);
  }

  const replacement = Buffer.from(STUB.padEnd(entry.size - 1, " ") + "\n");
  fs.writeSync(fd, replacement, 0, replacement.length, position);
  console.log(`t3code-mods: patched ${asarPath}`);
} catch (error) {
  console.error(`t3code-mods: ${error.message}`);
  process.exit(2);
} finally {
  fs.closeSync(fd);
}
