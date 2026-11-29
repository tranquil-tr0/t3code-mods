---
name: t3-mod-create
description: Create, change or fix a mod for the T3 Code desktop app (tray, buttons, UI tweaks, custom CSS, userscripts, patching T3's behaviour).
---

Create or change a mod for T3 Code. This repo is the mod loader (see its README); mods are separate from it. Each mod is one folder in `~/.t3/mods/<name>/`. Don't put mods in this repo, and don't change the loader unless the mod truly can't be built without it. If it can't, say so and ask first.

Read `examples/` in this repo before writing a mod. `example-mod` is the API template; `close-to-tray`, `commit-only` and `pr-draft-page` are working mods (main-process only, patches plus a renderer hook, and all three layers together).

## Mod anatomy
Folder name = mod name (kebab-case). A folder whose name starts with `_` is disabled. Every file is optional; use the fewest that do the job:

| file | runs | loaded |
|---|---|---|
| `main.cjs` | Electron main process | once at startup, before T3 boots |
| `renderer.js` | T3 page, main world (userscript), after the app's scripts | every page load |
| `style.css` | T3 page | every page load |
| `patches.cjs` | regex replace on web-bundle JS as it's served | definitions at startup, applied per asset load |

**`main.cjs`**: `module.exports = (api) => { ... }`. `api` contains:
- `electron`, `app`, `name`, `dir`, and `asarPath`, which is where to read T3's bundled files such as `apps/desktop/prod-resources/icons/*.png`.
- `log(...)` and `error(...)`, which print `[t3mods]` lines to T3's stdout/stderr. There are no log files.
- `onMainWindow(cb)`, which calls `cb(BrowserWindow)` for the main T3 window.
- `handle(channel, fn)`, which exposes `fn` to this mod's `renderer.js`. Only the T3 page can call it.

The mod runs before `app` is ready, so use `app.whenReady()` for anything that needs it. App-level listeners you add now run before T3's own, which is how close-to-tray catches `before-quit` first.

**`renderer.js`**: the body of a function. `mod.name` is the mod's name, and `mod.invoke(channel, ...args)` returns a Promise from the matching `api.handle`. `globalThis.__t3mods` is a shared object that patches can call into. The page is sandboxed with no Node, so do privileged work (fs, git, shell, opening URLs) in `main.cjs` through `handle`. The app is React: prefer a `MutationObserver` or event delegation to one-shot DOM edits, because React re-renders will wipe them.

**`style.css`**: class names are generated Tailwind classes and change between versions. Target `aria-label`, `role`, `data-*` attributes or the text structure.

**`patches.cjs`**: `module.exports = [{ name, file: /^Chunk-.*\.js$/, find: /regex/, replace: "..." }]`. `file` matches the asset's file name, which has a content hash, so match the stable prefix only. Use patches only when the behaviour can't be reached from the DOM or `main.cjs`. Keep them small: the best patch routes a value through a hook, e.g. `x.action` becomes `(globalThis.__t3mods?.myHook?.(x.action)??x.action)`, so the logic lives in `renderer.js`. The loader prints a warning for any patch that never applied.

## Work on a disabled copy
The user's running T3 re-reads `renderer.js` and `style.css` from `~/.t3/mods` whenever its page reloads. Build and test the mod as `~/.t3/mods/_<name>` (disabled), and only rename it to `<name>` once it works. When changing an existing mod, copy it to `_<name>`, work there, then move it back over the original.

## Finding patch targets
The UI bundle is in `/opt/t3code-bin/resources/app.asar` under `apps/server/dist/client/assets/`; the main process is `apps/desktop/dist-electron/main.cjs`. Extract it to a new empty temp directory, and delete that directory when you're done (it's about 360 MB):
```sh
src=$(mktemp -d) && npx -y @electron/asar extract /opt/t3code-bin/resources/app.asar "$src/app"
grep -l 'Some UI text' "$src"/app/apps/server/dist/client/assets/*.js
grep -o '.\{300\}Some UI text.\{300\}' "$src/app/apps/server/dist/client/assets/<Chunk>.js"
```
The code is minified, so anchor regexes on stable things (UI strings, property names, backtick string literals like `` action:`commit` ``) and match minified identifiers with `[\w$]+`, never literal one-letter names.

Before using a patch, prove it against the extracted chunk. Each patch must match exactly once, and the patched chunk must still parse. This applies every patch whose `file` matches the chunk, in order, like the loader does:
```sh
node -e '
const fs=require("fs"),path=require("path"),[chunk,patches,out]=process.argv.slice(1);
let s=fs.readFileSync(chunk,"utf8");
for (const p of require(patches)) {
  if (!p.file.test(path.basename(chunk))) continue;
  const n=(s.match(new RegExp(p.find.source,"g"))||[]).length;
  console.log(p.name,"matches:",n);
  s=s.replace(p.find,p.replace);
}
fs.writeFileSync(out,s);
' "$src/app/apps/server/dist/client/assets/<Chunk>.js" ~/.t3/mods/_<name>/patches.cjs "$src/patched.mjs" && node --check "$src/patched.mjs"
```

## Testing
Never quit or restart the user's T3 yourself: your own thread runs inside it. Test in an isolated instance instead. It uses the installed (patched) app with a throwaway HOME, so it gets its own `~/.t3`, its own single-instance lock and no projects. A blank T3 window will appear; tell the user before you launch it.
```sh
fh=$(mktemp -d); mkdir -p "$fh/.t3/mods"
ln -s ~/.t3/mod-loader "$fh/.t3/mod-loader"
cp -r ~/.t3/mods/_<name> "$fh/.t3/mods/<name>"     # only the mod under test, enabled
HOME=$fh XDG_CONFIG_HOME=$fh/.config XDG_STATE_HOME=$fh/.local/state XDG_DATA_HOME=$fh/.local/share \
  timeout 180 /usr/bin/t3code --remote-debugging-port=9336 >"$fh/out.log" 2>&1 &
pid=$!
# about 25 s later: grep t3mods "$fh/out.log"
# when finished: kill $pid; rm -rf "$fh"
```
- **Loader output:** `grep t3mods "$fh/out.log"` shows the mods loaded, patches applied and errors.
- **Renderer checks:** evaluate expressions in the page through CDP on port 9336. Get the target from `curl -s localhost:9336/json`, the one whose url starts with `t3code://app`, then send `Runtime.evaluate` over its `webSocketDebuggerUrl`. Write the helper script in its own temp directory.
- **Window close:** close-the-window behaviour can't be tested with `window.close()` from the page, because that destroys the window without a `close` event. Close it through the compositor instead (e.g. niri: `niri msg -j windows`, find the window by the test instance's PID, then `niri msg action close-window --id <id>`). Only ever target the test instance's windows.
- **Beyond the blank instance:** behaviour that needs real projects or threads (git buttons etc.) can't be exercised there. Verify what you can in isolation, enable the mod, then ask the user to fully quit T3 (tray menu Quit, not the window X) and reopen it. To see the loader's output, they need to start `t3code` from a terminal. Then have them try it.

`renderer.js` and `style.css` take effect on the next page load. `main.cjs` and `patches.cjs` only take effect after a full restart.

## Finish
Tell the user:
- the mod's name and folder, and what it does;
- which of the four files it uses;
- what you verified and how, and what you couldn't verify;
- whether the mod is enabled yet, and that a full T3 restart is needed if `main.cjs` or `patches.cjs` changed;
- any patch that will need updating when T3 updates.
