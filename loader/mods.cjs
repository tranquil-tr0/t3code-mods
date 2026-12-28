"use strict";
// The mods folder, shared by the loader and t3mods.mjs.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const MODS_DIR = process.env.T3MODS_DIR || path.join(os.homedir(), ".t3/mods");
const BUILD_DIR = process.env.T3MODS_BUILD_DIR || path.join(os.homedir(), ".t3/mod-build");
const FRONTEND_DIR = path.join(BUILD_DIR, "frontend");
const LOADER_FILES = ["main.cjs", "renderer.js", "style.css", "patches.cjs"];
const BUILD_FILES = ["source.patch", "static", "head.html"];
/** Turns a mod off without moving its folder, which T3's server may still load files from. */
const OFF_FILE = "disabled";

const has = (dir, files) => files.some((file) => fs.existsSync(path.join(dir, file)));

/** Every mod, on or off, in the order they are applied. */
function allMods() {
  if (!fs.existsSync(MODS_DIR)) return [];
  return fs
    .readdirSync(MODS_DIR, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith("."))
    .map(({ name }) => {
      const dir = path.join(MODS_DIR, name);
      return {
        name,
        dir,
        enabled: !name.startsWith("_") && !has(dir, [OFF_FILE]),
        usesLoader: has(dir, LOADER_FILES),
        usesBuild: has(dir, BUILD_FILES),
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

const enabledMods = () => allMods().filter((mod) => mod.enabled);

function findMod(name) {
  const mod = allMods().find((candidate) => candidate.name === name);
  if (!mod) throw new Error(`There is no mod called ${name}.`);
  return mod;
}

function setEnabled(name, enabled) {
  const { dir } = findMod(name);
  if (!enabled) return fs.writeFileSync(path.join(dir, OFF_FILE), "");
  if (name.startsWith("_")) {
    const target = path.join(MODS_DIR, name.slice(1));
    if (fs.existsSync(target)) throw new Error(`${name} can't be turned on because ${name.slice(1)} already exists.`);
    fs.renameSync(dir, target);
    return fs.rmSync(path.join(target, OFF_FILE), { force: true });
  }
  fs.rmSync(path.join(dir, OFF_FILE), { force: true });
}

module.exports = { MODS_DIR, BUILD_DIR, FRONTEND_DIR, allMods, enabledMods, findMod, setEnabled };
