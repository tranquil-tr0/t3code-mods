---
name: t3-mod-check
description: Check whether the user's T3 Code mods still work with the installed T3 version, and get broken ones fixed. Use after a T3 Code update, when a mod stopped working, when T3 shows a notice about mod problems or an outdated modded UI, or when asked to check/verify/audit the mods.
---

Check the mods in `~/.t3/mods` against the installed T3 Code without launching it, then fix what broke. A mod with a `source.patch` is a source mod, one with `main.cjs`, `patches.cjs`, `renderer.js` or `style.css` is a loader mod, and it can be both.

## Check source mods
Build them in a separate folder, which leaves the user's T3 alone:
```sh
T3MODS_BUILD_DIR=$(mktemp -d) node $REPO/t3mods.mjs build
```
`$REPO` is this repo. A failure names the mod that doesn't fit, or shows the type or build errors. It stops at the first mod that doesn't fit; add `--skip-failed` to see them all. A mod with only `static/` or `head.html` always builds, so check its UI below. Keep the folder for the UI check, then delete it.

## Check loader mods
```sh
node $SKILL/check.mjs              # all enabled mods
node $SKILL/check.mjs _<name>      # one mod, here a working copy
node $SKILL/check.mjs --all        # include disabled `_` mods
```
`$SKILL` is this skill's folder. The script reads the web bundle straight from `/opt/t3code-bin/resources/app.asar` (no extraction, about a second). It applies every patch the way the loader does: mods sorted by name, patches in order, on each web-client `.js` file whose name matches `file`. When it checks a `_<name>` copy, the copy stands in for `<name>`. Naming mods only limits what is reported; the other enabled mods are still applied. It exits 1 if anything is broken. Per mod it reports:
- **no file matches**: T3 renamed or merged the chunk.
- **find matched nothing**: the code around the anchor changed.
- **hint** (under either of those): the other chunks where the same `find` matches now. Often only `file` needs changing, but a match can capture a different object, so check what the names refer to there.
- **ambiguous**: the regex matches several times in one file. Only the first is replaced, which may be the wrong one. (One match in each of several files is fine, and so is a `g` regex.)
- **patched chunk no longer parses**: the replacement broke the JS. It names the mod whose patches break it on their own, or every mod touching that chunk if it only breaks in combination.
- syntax errors in `renderer.js` or any `.cjs` file, and malformed patch entries.

The loader only patches the web client. A mod that patches T3's server itself lists those patches in `server-patches.cjs`, in the `patches.cjs` format, and applies them from there. The script checks them against `apps/server/dist/**/*.mjs`; server patches kept anywhere else are not checked.

A `source.patch` is only noted here, not checked.

`OK` only means the patches apply and the result parses. It does not prove the mod behaves correctly. Renderer code can still break if T3 renamed an internal field, or if a header or `aria-label` the mod hooks onto changed.

## Confirm the UI
After a T3 update, also check that each mod's UI still appears, even if everything is `OK`: T3 0.1.17 wrapped the sidebar footer in an extra element, and two mods' buttons vanished while a patch check could not notice. Launch an isolated instance with the trial build as `--frontend` and each loader mod as `--mod` (see Testing in `t3-mod-create`) and look for each button, panel or changed label. If something is missing, first check whether T3 hides that area by default now (e.g. Git actions in the thread details panel).

## Fix
For a source mod, follow the `t3-mod-create` skill: `t3mods.mjs edit <name>` applies what still fits and lists the conflicts. Then export, and ask before the real `build`, because it reloads the user's T3 window.

For a loader mod, follow the same skill: work on a `_<name>` copy, find the new patch target in the extracted bundle, prove the patch, test in an isolated instance, then move it back. Patches that expose internals (`globalThis.__t3mods.<x>`) are the most likely to need checking at runtime, because the exposed objects' fields can change too.

Run `check.mjs _<name>` on the copy before swapping it in, then `check.mjs` until it reports all OK. If a mod also exists in this repo's `examples/`, copy the fixed files there and update the T3 version the README names. Mods that exist only in `~/.t3/mods` stay there; never add them to the repo.

## Report
Tell the user which mods were broken and why (from the check output), what changed in each fix, and what was verified at runtime versus only by `check.mjs`. Source mods need a rebuild. Changes to `patches.cjs` or `main.cjs` need a full T3 restart (tray menu Quit, then reopen).
