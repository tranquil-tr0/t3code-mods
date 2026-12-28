---
name: t3-mod-create
description: Create, change or fix a mod for the T3 Code desktop app (tray, buttons, UI tweaks, custom CSS, patching T3's behaviour).
---

Create or change a mod for T3 Code. Each mod is one folder in `~/.t3/mods/<name>/` (kebab-case; a `_` prefix or a file named `disabled` in it turns it off). Mods don't belong in this repo, and the loader and `t3mods.mjs` shouldn't change for one mod; if a mod can't work without that, say so and ask first. If a request is beyond what a mod can do, say so before writing anything, with a one-line reason and what it would take instead (a fork, an upstream request).

First check that T3 doesn't already have the feature: search its settings and docs in the checkout below.

## Pick the kind
| What it changes | Kind | Files |
|---|---|---|
| Anything in the window: components, styles, text, client logic | **Source mod**, built into a custom frontend | `source.patch` |
| Electron main process or T3's server | **Loader mod** | `main.cjs`, `server-patches.cjs` |

A mod can be both, e.g. a button that needs a privileged action. Loader mods can also inject into the page (`renderer.js`, `style.css`, `patches.cjs`; see the README). Older mods do that, but write new UI as a source mod, and move an old mod over when it needs more than a small fix. A mod can't have both `source.patch` and `patches.cjs`.

An add-on that someone else ships as built files is a mod folder with `static/` and `head.html`; see the README. It gets T3's full access, so read its code and tell the user what it can reach before installing it.

`$REPO` is this repo and `$SKILL` is this skill's folder.

## Source mods
```sh
node $REPO/t3mods.mjs edit <name>      # checkout of T3's source, with the mods before it and this one applied
cd ~/.t3/mod-build/edit
```
It refuses if the checkout holds unsaved work on another mod. That work may be another agent's or the user's, so ask before using `--discard`.

Edit the source like a normal T3 change; its own `AGENTS.md` describes the conventions. `git diff` shows your mod alone. What makes a mod survive T3 updates:
- Keep the edits to T3's existing files small. Put new code in new files, and add only an import and a line that uses it.
- Leave formatting, renames and nearby code alone.
- Reuse T3's components, hooks and state. Don't query the DOM or put anything on `globalThis`.
- Call only server and desktop APIs that already exist: the installed app's server and main process stay stock.

Check it in that checkout:
```sh
export PATH=$PWD/node_modules/.bin:$PATH
effect-tsgo vp check --no-fmt --no-lint apps/web                                  # types
(cd apps/web && vp test run --project unit <test files next to what you changed>)
(cd apps/web && APP_VERSION=<installed version> T3CODE_WEB_SOURCEMAP=0 vp build)  # writes apps/web/dist
```
Test `apps/web/dist` in an isolated instance (below), then save the patch:
```sh
node $REPO/t3mods.mjs export <name>
```
**Installing it reloads the user's T3 window**, which loses unsent text, so ask first:
```sh
node $REPO/t3mods.mjs build
```
This builds all enabled mods together and keeps the old frontend if anything fails. If the user hasn't chosen the frontend yet, tell them to open **View > Use Custom Frontend…** and paste the path it prints. Never edit T3's settings file for them.

If an existing mod no longer fits after a T3 update, `edit` applies what it can and lists the conflicts to resolve.

## Loader mods
The loader reads which files a mod has once, at startup, so adding a file or changing `main.cjs` needs a full T3 restart. Work on a disabled copy, `~/.t3/mods/_<name>`, and move it to `<name>` once it works.

**`main.cjs`**: `module.exports = (api) => { ... }`, run in the main process before T3 boots. App-level listeners added here run before T3's own. Use `app.whenReady()` for anything that needs it. `api` has:
- `electron`, `app`, `name`, `dir`, and `asarPath` for reading T3's bundled files.
- `log(...)` and `error(...)`, which print `[t3mods]` lines to T3's output. There are no log files. A modded frontend also shows errors to the user in a notice, so use `error` only for what they should know.
- `onMainWindow(cb)`, which calls `cb(BrowserWindow)` for the main window.
- `handle(channel, fn)`, which lets the page call `fn`. A source mod calls it with `window.t3modsBridge?.invoke("<name>", "<channel>", ...args)` and must cope when the loader isn't there.

**Server**: the loader doesn't patch T3's server. A mod has to wrap the server's spawn in `main.cjs` and add a `--require` hook. List the patches in `server-patches.cjs` as `[{ name, file: /^chunk-.*\.mjs$/, find: /regex/, replace: "..." }]` and have the hook read them from there, so `t3-mod-check` can check them. T3 discards the server's output, so report failures from `main.cjs`. `~/.t3/mods/open-in-winc`, if the user has it, is a working example.

Server code is minified. Find targets in `/opt/t3code-bin/resources/app.asar` under `apps/server/dist/` (`npx -y @electron/asar extract` into a new temp folder, about 360 MB; delete it afterwards). Anchor on property names and backtick strings, and match minified names with `[\w$]+`. File names carry a content hash and chunks get renamed, so match the stable prefix. Then run `node $REPO/.agents/skills/t3-mod-check/check.mjs _<name>`: every patch must match exactly once and the result must parse.

## Testing
Never quit or restart the user's T3: your own thread runs inside it. Use an isolated instance, which has its own home, settings and server:
```sh
$SKILL/test-instance.sh start --frontend ~/.t3/mod-build/edit/apps/web/dist --mod ~/.t3/mods/_<name> --project <git folder> -- <launcher>
$SKILL/test-instance.sh stop
```
- **Where it appears:** if you have a way to run GUI apps on a separate or headless display, run it there: pass the command that does so as `<launcher>`. It must stay in the foreground. Only if you have none, leave out `-- <launcher>` and tell the user beforehand that a T3 window will open.
- `--frontend` is for source mods and `--mod` for loader mods; `--mod` can be repeated. `--project` takes a git repo. Make a temporary one whose state shows the behaviour, never one of the user's.
- `start` gets past onboarding and prints the throwaway home and the loader's output. Only your mods should be listed. The full log is `<home>/out.log`.
- `stop` must print `stopped`. Always stop it when you're done. Only one can run at a time; if one is running that you didn't start, wait or ask.
- After a new `vp build`, the instance reloads by itself. Loader mods need a stop and start.

**In the page**, use CDP: `node $SKILL/cdp-eval.mjs '<expression>'` evaluates, awaits promises and prints JSON; `node $SKILL/cdp-shot.mjs out.png [x y w h]` takes a screenshot. Read the screenshot too: a correct DOM can still look wrong.

**Outside the page** (closing the window, tray, native menus and dialogs) CDP can't reach. If you can drive native UI on the instance's display, do it there and only touch windows of its process. Otherwise ask the user to try it.

**Prove the mod did it:** check the same state on stock T3 (`start` without `--frontend`), unless the mod only adds something new.

The instance has no provider, threads or linked environments. Test what you can, and list the rest for the user to try.

## Finish
Tell the user:
- the mod's name, what it does, and whether it's a source mod, a loader mod or both;
- what you verified and how, and what you couldn't;
- whether it's installed yet, and what they still need to do: allow the rebuild, choose the frontend, or fully restart T3 (tray menu Quit; closing the window may only hide it).
