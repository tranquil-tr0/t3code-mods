#!/usr/bin/env node
// Check every mod in ~/.t3/mods against the installed T3 Code, without launching it.
// Patches are applied like loader/host.cjs does (mods sorted by name, each patch in order, on
// every web-client .js file whose name matches `file`), reading the bundle straight from app.asar.
// Usage: node check.mjs [mod...] [--all] [--asar <path>] [--mods <dir>]
//   mod...  report only these; the other enabled mods are still applied, as in the loader
//   --all   also check disabled `_` mods
// A checked `_name` stands in for `name`, so a working copy is tested as if it were swapped in.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
import { parseArgs } from "node:util";

const { values: options, positionals: names } = parseArgs({
  allowPositionals: true,
  options: {
    all: { type: "boolean", default: false },
    asar: { type: "string", default: "/opt/t3code-bin/resources/app.asar" },
    mods: { type: "string", default: process.env.T3MODS_DIR || path.join(os.homedir(), ".t3/mods") },
  },
});
const ASAR = options.asar;
const MODS_DIR = path.resolve(options.mods);
const SERVER_DIR = "apps/server/dist";
const CLIENT_DIR = `${SERVER_DIR}/client`;

// --- minimal asar reader (header: two pickles, then a JSON tree of {files} / {offset,size}) ---
const fd = fs.openSync(ASAR, "r");
const head = Buffer.alloc(16);
fs.readSync(fd, head, 0, 16, 0);
const headerSize = head.readUInt32LE(4);
const json = Buffer.alloc(head.readUInt32LE(12));
fs.readSync(fd, json, 0, json.length, 16);
const tree = JSON.parse(json.toString("utf8"));
const dataStart = 8 + headerSize;

function entry(p) {
  let node = tree;
  for (const part of p.split("/")) node = node?.files?.[part];
  return node;
}
function readAsar(p) {
  const e = entry(p);
  if (e.unpacked) return fs.readFileSync(path.join(`${ASAR}.unpacked`, p), "utf8");
  const buf = Buffer.alloc(e.size);
  fs.readSync(fd, buf, 0, e.size, dataStart + Number(e.offset));
  return buf.toString("utf8");
}
function listFiles(dir, ext) {
  const out = [];
  const walk = (node, rel) => {
    for (const [name, child] of Object.entries(node.files ?? {})) {
      const p = `${rel}/${name}`;
      if (child.files) walk(child, p);
      else if (name.endsWith(ext)) out.push(p);
    }
  };
  walk(entry(dir), dir);
  return out;
}

const version = JSON.parse(readAsar("package.json")).version;
const require = createRequire(import.meta.url);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "t3-mod-check-"));
process.on("exit", () => fs.rmSync(tmp, { recursive: true, force: true }));
/** Syntax error in `file`, or null. */
function nodeCheck(file) {
  // `node --check` prints the offending (minified, huge) line before the error, and exits before a
  // pipe has taken all of it, so send stderr to a file.
  const log = path.join(tmp, "stderr.txt");
  const stderr = fs.openSync(log, "w");
  const { status } = spawnSync(process.execPath, ["--check", file], { stdio: ["ignore", "ignore", stderr] });
  fs.closeSync(stderr);
  if (status === 0) return null;
  const lines = fs.readFileSync(log, "utf8").split("\n");
  return (lines.find((l) => /^\w*Error\b/.test(l)) ?? "syntax error").slice(0, 200);
}

// --- pick mods ---
const baseName = (name) => name.replace(/^_/, "");
const folders = fs.readdirSync(MODS_DIR, { withFileTypes: true })
  .filter((e) => e.isDirectory() && !e.name.startsWith("."))
  .map((e) => e.name);
const unknown = names.filter((name) => !folders.includes(name));
if (unknown.length) {
  console.error(`No such mod in ${MODS_DIR}: ${unknown.join(", ")}\nMods: ${folders.join(", ")}`);
  process.exit(2);
}
const copies = folders.filter((name) => name.startsWith("_") && (options.all || names.includes(name)));
const mods = folders
  .filter((name) => copies.includes(name) || (!name.startsWith("_") && (names.includes(name) || !copies.includes(`_${name}`))))
  .map((name) => ({ name, dir: path.join(MODS_DIR, name), problems: [], notes: [] }))
  .sort((a, b) => baseName(a.name).localeCompare(baseName(b.name)));
const clash = names.find((name) => names.includes(`_${name}`));
if (clash) {
  console.error(`${clash} and _${clash} are versions of the same mod; check one at a time.`);
  process.exit(2);
}

// --- load mods ---
/** patches.cjs applies to the web client; server-patches.cjs to the server (applied by the mod itself). */
const targets = [
  { file: "patches.cjs", assets: listFiles(CLIENT_DIR, ".js"), patches: [] },
  { file: "server-patches.cjs", assets: listFiles(SERVER_DIR, ".mjs"), patches: [] },
];

function entryProblem(p) {
  if (!(p?.file instanceof RegExp)) return "`file` must be a regex";
  if (!(p.find instanceof RegExp) && typeof p.find !== "string") return "`find` must be a regex or string";
  if (typeof p.replace !== "string" && typeof p.replace !== "function") return "`replace` must be a string or function";
  return null;
}

for (const mod of mods) {
  const files = fs.readdirSync(mod.dir);
  for (const target of targets) {
    if (!files.includes(target.file)) continue;
    try {
      for (const [i, p] of require(path.join(mod.dir, target.file)).entries()) {
        const problem = entryProblem(p);
        const name = p?.name ?? `patch #${i + 1}`;
        if (problem) mod.problems.push(`${target.file}: ${name}: ${problem}`);
        else target.patches.push({ ...p, name, mod, hits: [] });
      }
    } catch (error) {
      mod.problems.push(`${target.file} failed to load: ${error.message}`);
    }
  }
  for (const file of files.filter((f) => f.endsWith(".cjs") && !targets.some((t) => t.file === f))) {
    const error = nodeCheck(path.join(mod.dir, file));
    if (error) mod.problems.push(`${file} has a syntax error: ${error}`);
  }
  if (files.includes("renderer.js")) {
    try {
      new Function(fs.readFileSync(path.join(mod.dir, "renderer.js"), "utf8")); // it's a function body
    } catch (error) {
      mod.problems.push(`renderer.js has a syntax error: ${error.message}`);
    }
  }
}

// --- apply patches like the loader, then make sure every patched chunk still parses ---
const countMatches = (find, source) =>
  typeof find === "string"
    ? source.split(find).length - 1
    : (source.match(new RegExp(find.source, find.flags.includes("g") ? find.flags : `${find.flags}g`)) ?? []).length;

function parseError(base, source) {
  const out = path.join(tmp, base.replace(/\.m?js$/, ".mjs"));
  fs.writeFileSync(out, source);
  return nodeCheck(out);
}

function applyPatches({ assets, patches }) {
  for (const asset of assets) {
    const base = path.posix.basename(asset);
    const relevant = patches.filter((p) => p.file.test(base));
    if (!relevant.length) continue;
    const original = readAsar(asset);
    let source = original;
    const touched = new Set();
    for (const p of relevant) {
      const count = countMatches(p.find, source);
      if (count) p.hits.push({ base, count });
      const next = source.replace(p.find, p.replace);
      if (next !== source) touched.add(p.mod);
      source = next;
    }
    if (!touched.size) continue;
    const error = parseError(base, source);
    if (!error) continue;
    // Blame the mods whose patches break the chunk on their own; else the combination.
    const alone = [...touched].filter((mod) =>
      parseError(base, relevant.filter((p) => p.mod === mod).reduce((s, p) => s.replace(p.find, p.replace), original)));
    for (const mod of alone.length ? alone : touched)
      mod.problems.push(`patched ${base} no longer parses${alone.length ? "" : " (only together with the other mods patching it)"}: ${error}`);
  }
}

/** Where a patch that no longer applies would match now. */
function relocationHint({ assets, sources }, patch) {
  if (!sources.length) for (const asset of assets) sources.push({ base: path.posix.basename(asset), source: readAsar(asset) });
  const found = sources
    .map(({ base, source }) => ({ base, count: countMatches(patch.find, source) }))
    .filter(({ base, count }) => count && !patch.file.test(base));
  if (!found.length) return "not found in any other chunk either, so the code itself changed";
  const shown = found.slice(0, 5).map(({ base, count }) => (count > 1 ? `${base}×${count}` : base)).join(", ");
  return `matches in ${shown}${found.length > 5 ? ` and ${found.length - 5} more` : ""}; check that it captures the right objects there`;
}

function report(target) {
  for (const p of target.patches) {
    const files = target.assets.map((a) => path.posix.basename(a)).filter((b) => p.file.test(b));
    const ambiguous = p.find instanceof RegExp && p.find.global ? [] : p.hits.filter((h) => h.count > 1);
    if (!p.hits.length) {
      const reason = files.length ? `find matched nothing in ${files.join(", ")}` : `no file matches ${p.file} (chunk renamed?)`;
      p.mod.problems.push(`${p.name}: ${reason}\n         hint: ${relocationHint(target, p)}`);
    } else if (ambiguous.length) {
      p.mod.problems.push(`${p.name}: ambiguous, only the first match in a file is replaced (${ambiguous.map((h) => `${h.base}×${h.count}`).join(", ")})`);
    } else p.mod.notes.push(`${p.name} → ${p.hits.map((h) => h.base).join(", ")}`);
  }
}

for (const target of targets) {
  applyPatches(target);
  report({ ...target, sources: [] });
}

// --- print ---
const shown = names.length ? mods.filter((mod) => names.includes(mod.name)) : mods;
console.log(`T3 Code ${version} · ${MODS_DIR}`);
let broken = 0;
for (const mod of shown) {
  const ok = mod.problems.length === 0;
  if (!ok) broken++;
  console.log(`${ok ? "OK    " : "BROKEN"} ${mod.name}${mod.notes.length ? `  (${mod.notes.join("; ")})` : ""}`);
  for (const problem of mod.problems) console.log(`       - ${problem}`);
}
console.log(broken ? `${broken} of ${shown.length} mods need fixing.` : shown.length === 1 ? "Mod OK." : `All ${shown.length} mods OK.`);
process.exit(broken ? 1 : 0);
