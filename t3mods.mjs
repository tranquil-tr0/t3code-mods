#!/usr/bin/env node
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";

const COMMAND = `node ${process.argv[1]}`;
const USAGE = `Usage: ${COMMAND} <command>
  build [--from <source>] [--skip-failed]   build T3's UI with your mods
  edit <mod> [--from <source>] [--discard]  open a checkout to create or change a mod
  export <mod>                              save that checkout's changes as the mod's patch

<source> is <repo>@<ref>, where <repo> is owner/name on GitHub, a URL or a local folder.
It defaults to pingdotgg/t3code at the version you have installed. If <ref> isn't a release
tag, add --t3-version <version> to say which T3 Code version the source is based on.`;

const STOCK_REPO = "pingdotgg/t3code";
const ASAR = "/opt/t3code-bin/resources/app.asar";
const MODS_DIR = process.env.T3MODS_DIR || path.join(os.homedir(), ".t3/mods");
const BUILD_DIR = process.env.T3MODS_BUILD_DIR || path.join(os.homedir(), ".t3/mod-build");
const SOURCE_DIR = path.join(BUILD_DIR, "source");
const EDIT_DIR = path.join(BUILD_DIR, "edit");
const FRONTEND_DIR = path.join(BUILD_DIR, "frontend");
const BASE_HEADER = "T3-Version: ";
const RELEASE_TAG = /^v(\d+\.\d+\.\d+(?:-[\w.]+)?)$/;

class UserError extends Error {}
const fail = (message) => {
  throw new UserError(message);
};

function run(command, args, { cwd, input } = {}) {
  const result = spawnSync(command, args, { cwd, input, encoding: "utf8", maxBuffer: 1 << 28 });
  if (result.error) fail(`cannot run ${command}: ${result.error.message}`);
  return result;
}
function git(cwd, ...args) {
  const result = run("git", args, { cwd });
  if (result.status !== 0) fail(`git ${args[0]} failed in ${cwd}:\n${result.stderr.trim()}`);
  return result.stdout;
}

/** Runs a slow step with its output in a log file, which is only shown if the step fails. */
function step(name, command, args, { cwd, env }) {
  const log = path.join(BUILD_DIR, `${name}.log`);
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const output = fs.openSync(log, "w");
    const child = spawn(command, args, { cwd, env: { ...process.env, ...env }, stdio: ["ignore", output, output] });
    fs.closeSync(output);
    child.once("error", (error) => reject(new UserError(`${name}: cannot run ${command}: ${error.message}`)));
    child.once("exit", (code) => {
      if (code === 0) {
        console.log(`  ${name} finished in ${Math.round((Date.now() - started) / 1000)}s`);
        return resolve();
      }
      const tail = fs.readFileSync(log, "utf8").trimEnd().split("\n").slice(-40).join("\n");
      reject(new UserError(`${name} failed:\n${tail}\n\nFull log: ${log}`));
    });
  });
}

function installedVersion() {
  const fd = fs.openSync(ASAR, "r");
  try {
    const read = (length, position) => {
      const buffer = Buffer.alloc(length);
      fs.readSync(fd, buffer, 0, length, position);
      return buffer;
    };
    const head = read(16, 0);
    const entry = JSON.parse(read(head.readUInt32LE(12), 16).toString("utf8")).files["package.json"];
    return JSON.parse(read(entry.size, 8 + head.readUInt32LE(4) + Number(entry.offset)).toString("utf8")).version;
  } finally {
    fs.closeSync(fd);
  }
}

function repoUrl(repo) {
  const local = path.resolve(repo.replace(/^~(?=\/)/, os.homedir()));
  if (fs.existsSync(local)) return `file://${local}`;
  if (/^[\w.-]+\/[\w.-]+$/.test(repo)) return `https://github.com/${repo}`;
  return repo;
}

function resolveSource({ from, "t3-version": explicitVersion }) {
  const installed = installedVersion();
  const [, repo, ref] = /^(.+?)(?:@([^@:]+))?$/.exec(from ?? `${STOCK_REPO}@v${installed}`);
  const t3Version = explicitVersion ?? RELEASE_TAG.exec(ref ?? "")?.[1];
  if (!t3Version) fail(`Add --t3-version: ${from} doesn't name a release tag, so its T3 Code version is unknown.`);
  if (t3Version !== installed) {
    console.warn(`Warning: this source is for T3 Code ${t3Version}, but you have ${installed} installed.`);
  }
  return { label: ref ? `${repo}@${ref}` : repo, url: repoUrl(repo), ref: ref ?? "HEAD", t3Version };
}

/** Enabled mods with a source patch, in the order they are applied. */
function modFolders() {
  return fs
    .readdirSync(MODS_DIR, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !/^[_.]/.test(entry.name))
    .map(({ name }) => ({ name, dir: path.join(MODS_DIR, name), patch: path.join(MODS_DIR, name, "source.patch") }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

const listMods = () => modFolders().filter((mod) => fs.existsSync(mod.patch));

function checkout(dir, source) {
  if (!fs.existsSync(path.join(dir, ".git"))) {
    fs.mkdirSync(dir, { recursive: true });
    git(dir, "init", "--quiet");
  }
  git(dir, "fetch", "--quiet", "--depth", "1", source.url, source.ref);
  git(dir, "checkout", "--quiet", "--force", "--detach", "FETCH_HEAD");
  git(dir, "clean", "--quiet", "-fd");
}

/** `git apply --3way` can only merge a patch if the files it was made from are in the repository. */
function fetchPatchBase(dir, version) {
  const ref = `refs/t3mods/v${version}`;
  if (run("git", ["rev-parse", "--verify", "--quiet", ref], { cwd: dir }).status === 0) return;
  git(dir, "fetch", "--quiet", "--depth", "1", repoUrl(STOCK_REPO), `+refs/tags/v${version}:${ref}`);
}

const LOADER_FILES = ["main.cjs", "renderer.js", "style.css", "patches.cjs"];

/** Enabled mods that need the loader for some or all of what they do. */
const loaderMods = () =>
  modFolders()
    .filter(({ dir }) => LOADER_FILES.some((file) => fs.existsSync(path.join(dir, file))))
    .map(({ name }) => name);

function commit(dir, message) {
  const identity = ["-c", "user.name=t3mods", "-c", "user.email=t3mods@localhost", "-c", "commit.gpgSign=false"];
  git(dir, ...identity, "commit", "--quiet", "--no-verify", "--allow-empty", "-m", message);
}

/** Applies a whole mod or none of it. Returns what went wrong, or null. */
function applyMod(dir, mod) {
  if (fs.existsSync(path.join(mod.dir, "patches.cjs"))) {
    return "it has both source.patch and patches.cjs, so the loader would change the built UI again";
  }
  const patch = fs.readFileSync(mod.patch, "utf8");
  const base = patch.startsWith(BASE_HEADER) ? patch.slice(BASE_HEADER.length, patch.indexOf("\n")).trim() : null;
  if (!base) return `source.patch must start with "${BASE_HEADER}<version>"`;
  fetchPatchBase(dir, base);
  const result = run("git", ["apply", "--3way", "--whitespace=nowarn", mod.patch], { cwd: dir });
  if (result.status !== 0) {
    git(dir, "reset", "--quiet", "--hard");
    git(dir, "clean", "--quiet", "-fd");
    return result.stderr.trim();
  }
  commit(dir, mod.name);
  return null;
}

function applyMods(dir, mods, { skipFailed }) {
  const applied = [];
  for (const mod of mods) {
    const problem = applyMod(dir, mod);
    if (!problem) {
      applied.push(mod.name);
      console.log(`  applied ${mod.name}`);
    } else if (skipFailed) {
      console.warn(`  SKIPPED ${mod.name}:\n${problem.replace(/^/gm, "    ")}`);
    } else {
      fail(`${mod.name} does not apply:\n${problem}\n\nFix it with: ${COMMAND} edit ${mod.name}\nOr build without it: ${COMMAND} build --skip-failed`);
    }
  }
  return applied;
}

const workspacePath = (dir) => ({ PATH: `${path.join(dir, "node_modules/.bin")}${path.delimiter}${process.env.PATH}` });

const install = (dir) =>
  step(
    "install",
    "pnpm",
    ["install", "--frozen-lockfile", ...["@t3tools/monorepo", "@t3tools/web...", "@t3tools/oxlint-plugin-t3code..."].flatMap((name) => ["--filter", name])],
    { cwd: dir },
  );

const STATIC_DIR = "static";
const HEAD_FILE = "head.html";

/** Adds ready-made files to the built frontend: a mod's static/ folder, and head.html's tags to the page. */
function addStaticFiles(dist, mod) {
  const from = path.join(mod.dir, STATIC_DIR);
  if (fs.existsSync(from)) {
    const existing = fs
      .readdirSync(from, { recursive: true, withFileTypes: true })
      .filter((entry) => !entry.isDirectory())
      .map((entry) => path.relative(from, path.join(entry.parentPath, entry.name)))
      .filter((file) => fs.existsSync(path.join(dist, file)));
    if (existing.length > 0) fail(`${mod.name}: ${STATIC_DIR}/ would replace files that are already in the frontend:\n${existing.join("\n")}`);
    fs.cpSync(from, dist, { recursive: true });
  }
  const head = path.join(mod.dir, HEAD_FILE);
  if (fs.existsSync(head)) addToHead(dist, "</head>", (tag) => `${fs.readFileSync(head, "utf8").trim()}${tag}`);
}

function addToHead(dist, tag, replace) {
  const index = path.join(dist, "index.html");
  const html = fs.readFileSync(index, "utf8");
  if (!html.includes(tag)) fail(`the built index.html has no ${tag}`);
  fs.writeFileSync(index, html.replace(tag, replace));
}

function finishFrontend(dist, info) {
  const assets = path.join(dist, "t3mods");
  fs.mkdirSync(assets);
  fs.copyFileSync(path.join(import.meta.dirname, "frontend/notice.js"), path.join(assets, "notice.js"));
  fs.writeFileSync(path.join(assets, "build.json"), `${JSON.stringify(info, null, 2)}\n`);
  addToHead(dist, "<head>", (tag) => `${tag}<script src="/t3mods/notice.js"></script>`);
}

/** T3 saves the folder's real path, so the build must replace this folder and not a symlink. */
function publish(dist) {
  const old = `${FRONTEND_DIR}.old`;
  fs.rmSync(old, { recursive: true, force: true });
  if (fs.existsSync(FRONTEND_DIR)) fs.renameSync(FRONTEND_DIR, old);
  fs.renameSync(dist, FRONTEND_DIR);
  fs.rmSync(old, { recursive: true, force: true });
}

async function build(options) {
  const source = resolveSource(options);
  const mods = listMods();
  console.log(`Source: ${source.label}`);
  checkout(SOURCE_DIR, source);
  const commitId = git(SOURCE_DIR, "rev-parse", "HEAD").trim();
  const applied = applyMods(SOURCE_DIR, mods, { skipFailed: options["skip-failed"] });
  await install(SOURCE_DIR);

  const env = { ...workspacePath(SOURCE_DIR), APP_VERSION: source.t3Version, T3CODE_WEB_SOURCEMAP: "0" };
  const results = await Promise.allSettled([
    step("build", "vp", ["build"], { cwd: path.join(SOURCE_DIR, "apps/web"), env }),
    step("typecheck", "effect-tsgo", ["vp", "check", "--no-fmt", "--no-lint", "apps/web"], { cwd: SOURCE_DIR, env }),
  ]);
  const problems = results.filter(({ status }) => status === "rejected").map(({ reason }) => reason.message);
  if (problems.length > 0) fail(problems.join("\n\n"));

  const dist = path.join(SOURCE_DIR, "apps/web/dist");
  const staticMods = modFolders().filter(({ dir }) => [STATIC_DIR, HEAD_FILE].some((name) => fs.existsSync(path.join(dir, name))));
  for (const mod of staticMods) {
    addStaticFiles(dist, mod);
    console.log(`  added files of ${mod.name}`);
  }
  const included = [...new Set([...applied, ...staticMods.map(({ name }) => name)])].sort();
  finishFrontend(dist, {
    t3Version: source.t3Version,
    source: source.label,
    commit: commitId,
    mods: included,
    loaderMods: loaderMods(),
    installLoaderCommand: path.join(import.meta.dirname, "install.sh"),
    builtAt: new Date().toISOString(),
    // Without --from, the same command follows the installed version.
    rebuildCommand: options.from ? null : `${COMMAND} build`,
  });
  publish(dist);
  console.log(`Built T3 Code ${source.t3Version} with ${included.join(", ") || "no mods"}:\n  ${FRONTEND_DIR}`);
  console.log("First time: in T3 Code, open View > Use Custom Frontend… and paste that path.");
}

const validModName = (name) =>
  /^[a-z0-9][a-z0-9-]*$/.test(name ?? "") ? name : fail("Name the mod in kebab-case, e.g. my-mod");

function currentPatch(dir) {
  git(dir, "add", "--all");
  return git(dir, "diff", "--cached", "--binary", "--full-index", "HEAD");
}

const editStateFile = path.join(BUILD_DIR, "edit.json");
const readEditState = () => (fs.existsSync(editStateFile) ? JSON.parse(fs.readFileSync(editStateFile, "utf8")) : null);

async function edit(options, name) {
  validModName(name);
  const previous = readEditState();
  if (previous && !options.discard && currentPatch(EDIT_DIR) !== previous.saved) {
    fail(`${EDIT_DIR} has unsaved changes to ${previous.mod}.\nSave them with: ${COMMAND} export ${previous.mod}\nOr drop them with: --discard`);
  }
  const source = resolveSource(options);
  checkout(EDIT_DIR, source);

  // A mod is edited on top of the mods applied before it, as it will be in the build.
  const base = git(EDIT_DIR, "rev-parse", "HEAD").trim();
  const mods = listMods();
  applyMods(EDIT_DIR, mods.filter((mod) => mod.name.localeCompare(name) < 0), { skipFailed: false });
  const existing = path.join(MODS_DIR, name, "source.patch");
  let conflicts = null;
  if (fs.existsSync(existing)) {
    const patchVersion = fs.readFileSync(existing, "utf8").split("\n", 1)[0].slice(BASE_HEADER.length);
    fetchPatchBase(EDIT_DIR, patchVersion);
    const result = run("git", ["apply", "--3way", "--whitespace=nowarn", existing], { cwd: EDIT_DIR });
    if (result.status !== 0) conflicts = result.stderr.trim();
  }
  // Unmerged files can't be diffed until the conflict is resolved, so they never count as saved.
  const saved = conflicts ? null : currentPatch(EDIT_DIR);
  fs.writeFileSync(editStateFile, JSON.stringify({ mod: name, t3Version: source.t3Version, base, saved }));
  await install(EDIT_DIR);

  console.log(`Ready: ${EDIT_DIR}`);
  if (conflicts) console.log(`The old patch doesn't fully fit. Resolve this first:\n${conflicts}`);
  console.log(`Live preview: cd ${EDIT_DIR} && node_modules/.bin/vp run dev:web\nSave: ${COMMAND} export ${name}`);
}

/** The edited mod's changes without the mods applied before it, or null if it builds on their changes. */
function standalonePatch(base) {
  const edited = git(EDIT_DIR, "write-tree").trim();
  const merge = run("git", ["merge-tree", "--write-tree", "--merge-base=HEAD", base, edited], { cwd: EDIT_DIR });
  if (merge.status > 1) fail(merge.stderr.trim());
  return merge.status === 0 ? git(EDIT_DIR, "diff", "--binary", "--full-index", base, merge.stdout.trim()) : null;
}

function exportMod(name) {
  validModName(name);
  const state = readEditState();
  if (state?.mod !== name) fail(`${name} isn't being edited. Start with: ${COMMAND} edit ${name}`);
  const unresolved = run("git", ["grep", "-lE", "^(<<<<<<<|>>>>>>>) "], { cwd: EDIT_DIR }).stdout;
  const changed = new Set(git(EDIT_DIR, "diff", "--name-only", "HEAD").split("\n"));
  const conflicted = unresolved.split("\n").filter((file) => file && changed.has(file));
  if (conflicted.length > 0) fail(`Resolve the conflicts first:\n${conflicted.join("\n")}`);
  const patch = currentPatch(EDIT_DIR);
  if (!patch) fail("There are no changes to save.");

  const standalone = standalonePatch(state.base);
  if (!standalone) console.warn(`${name} changes the same lines as a mod applied before it, so it only works together with that mod.`);
  const file = path.join(MODS_DIR, name, "source.patch");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${BASE_HEADER}${state.t3Version}\n\n${standalone ?? patch}`);
  fs.writeFileSync(editStateFile, JSON.stringify({ ...state, saved: patch }));
  console.log(`Saved ${file}`);
}

/** Two runs at once would overwrite each other's checkout. */
function lock() {
  const file = path.join(BUILD_DIR, "lock");
  fs.mkdirSync(BUILD_DIR, { recursive: true });
  if (fs.existsSync(file)) {
    const pid = Number(fs.readFileSync(file, "utf8"));
    if (pid && fs.existsSync(`/proc/${pid}`)) fail(`Another t3mods command is running (pid ${pid}).`);
    fs.rmSync(file);
  }
  fs.writeFileSync(file, String(process.pid), { flag: "wx" });
  process.on("exit", () => fs.rmSync(file, { force: true }));
}

try {
  const { values: options, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      from: { type: "string" },
      "t3-version": { type: "string" },
      "skip-failed": { type: "boolean", default: false },
      discard: { type: "boolean", default: false },
    },
  });
  const [command, name] = positionals;
  const commands = { build: () => build(options), edit: () => edit(options, name), export: () => exportMod(name) };
  if (!Object.hasOwn(commands, command ?? "")) fail(USAGE);
  lock();
  await commands[command]();
} catch (error) {
  if (!(error instanceof UserError) && !error.code?.startsWith("ERR_PARSE_ARGS")) throw error;
  console.error(error.message);
  process.exitCode = 1;
}
