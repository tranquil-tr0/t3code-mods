---
name: t3-mod-create
description: Trigger this if the user says 'mod create', or asks to create, change or fix a mod for the T3 Code desktop app (tray, buttons, UI tweaks, custom CSS, userscripts, patching T3's behaviour). Not for mods to Claude Code itself.
---

Create or change a mod for T3 Code. Mods are loaded by the user's mod loader (`~/Projects/t3code-mods`, see its README). Each mod is one folder in `~/.t3/mods/<name>/`, separate from the loader repo. Don't put mods in the loader repo, and don't change the loader unless the mod truly can't be built without it. If it can't, say so and ask first.

Reference: `~/Projects/t3code-mods/examples/example-mod/` (API template) and the existing mods in `~/.t3/mods/`. Read them before writing a new mod.

## Mod anatomy
Folder name = mod name (kebab-case). Folders starting with `_` or `.`, or containing a file named `disabled`, are skipped. Every file is optional; use the fewest that do the job:

| file | runs | loaded |
|---|---|---|
| `main.cjs` | Electron main process | once at startup, before T3 boots |
| `renderer.js` | T3 page, main world (userscript), after the app's scripts | every page load |
| `style.css` | T3 page | every page load |
| `patches.cjs` | regex replace on web-bundle JS as it's served | definitions at startup, applied per asset load |

**`main.cjs`**: `module.exports = (api) => { ... }`. `api` contains:
- `electron`, `app`, `name`, `dir`, and `asarPath`, which is where to read T3's bundled files such as `apps/desktop/prod-resources/icons/*.png`.
- `log(...)` and `error(...)`, which write to the loader log.
- `onMainWindow(cb)`, which calls `cb(BrowserWindow)` for the main T3 window.
- `handle(channel, fn)`, which exposes `fn` to this mod's `renderer.js`. Only the T3 page can call it.

The mod runs before `app` is ready, so use `app.whenReady()` for anything that needs it. Listeners you add now run before T3's own, which is how close-to-tray catches `before-quit` first.

**`renderer.js`**: the body of a function. `mod.name` is the mod's name, and `mod.invoke(channel, ...args)` returns a Promise from the matching `api.handle`. `globalThis.__t3mods` is a shared object that patches can call into. The page is sandboxed with no Node, so do privileged work (fs, git, shell, opening URLs) in `main.cjs` through `handle`. The app is React: prefer a `MutationObserver` or event delegation to one-shot DOM edits, because React re-renders will wipe them.

**`style.css`**: class names are generated Tailwind classes and change between versions. Target `aria-label`, `role`, `data-*` attributes or the text structure.

**`patches.cjs`**: `module.exports = [{ name, file: /^Chunk-.*\.js$/, find: /regex/, replace: "..." }]`. `file` matches the asset's file name, which has a content hash, so match the stable prefix only. Use patches only when the behaviour can't be reached from the DOM or `main.cjs`. Keep them small: the best patch routes a value through a hook, e.g. `x.action` becomes `(globalThis.__t3mods?.myHook?.(x.action)??x.action)`, so the logic lives in `renderer.js`. The loader logs any patch that never applied.

## Finding patch targets
The UI bundle is in `/opt/t3code-bin/resources/app.asar` under `apps/server/dist/client/assets/`; the main process is `apps/desktop/dist-electron/main.cjs`. Extract it to a new empty temp directory and delete that directory when you're done (it's about 360 MB in /tmp):
```sh
src=$(mktemp -d) && npx -y @electron/asar extract /opt/t3code-bin/resources/app.asar "$src/app"
grep -l 'Some UI text' "$src"/app/apps/server/dist/client/assets/*.js
grep -o '.\{300\}Some UI text.\{300\}' "$src/app/apps/server/dist/client/assets/<Chunk>.js"
```
The code is minified, so anchor regexes on stable things (UI strings, property names, backtick string literals like `` action:`commit` ``) and match minified identifiers with `[\w$]+`, never literal one-letter names.

Before installing a patch, prove it against the extracted file. It must match exactly once, and the result must parse:
```sh
node -e '
const fs=require("fs"),f=process.argv[1],p=require(process.argv[2]);
for (const x of p){const s=fs.readFileSync(f,"utf8");const n=(s.match(new RegExp(x.find.source,"g"))||[]).length;console.log(x.name,"matches:",n);fs.writeFileSync("/tmp/patched.mjs",s.replace(x.find,x.replace));}
' "$src/app/apps/server/dist/client/assets/<Chunk>.js" ~/.t3/mods/<name>/patches.cjs && node --check /tmp/patched.mjs && rm /tmp/patched.mjs
```

## Testing
Never quit or restart the user's T3 yourself: your own thread runs inside it. Test in an isolated instance instead. It uses the installed (patched) app with a throwaway HOME, so it gets its own `~/.t3`, its own single-instance lock and no projects. A blank T3 window will appear; tell the user before you launch it.
```sh
fh=$(mktemp -d); mkdir -p "$fh/.t3/mods"
ln -s ~/.t3/mod-loader "$fh/.t3/mod-loader"
cp -r ~/.t3/mods/<name> "$fh/.t3/mods/"          # only the mod under test
HOME=$fh XDG_CONFIG_HOME=$fh/.config XDG_STATE_HOME=$fh/.local/state XDG_DATA_HOME=$fh/.local/share \
  timeout 180 /usr/bin/t3code --remote-debugging-port=9336 >"$fh/out.log" 2>&1 &
pid=$!
# ... about 25 s later: cat "$fh/.local/state/t3code-mods/loader.log"
# when finished: kill $pid; rm -rf "$fh"
```
- **Loader log:** `$fh/.local/state/t3code-mods/loader.log` lists the mods loaded, patches applied and errors.
- **Renderer checks:** evaluate expressions in the page through CDP on port 9336. Get the target from `curl -s localhost:9336/json`, the one whose url starts with `t3code://app`, then send `Runtime.evaluate` over its `webSocketDebuggerUrl`. Write the helper script in its own temp directory.
- **Window close:** close-the-window behaviour can't be tested with `window.close()` from the page, because that destroys the window without a `close` event. Close it through the compositor instead (niri: `niri msg -j windows`, find the window by the test instance's PID, then `niri msg action close-window --id <id>`). Only ever target the test instance's windows.
- **Beyond the blank instance:** behaviour that needs real projects or threads (git buttons etc.) can't be exercised there. Verify what you can in isolation, then ask the user to fully quit T3 (tray menu Quit, not the window X) and reopen it. Afterwards, check `~/.local/state/t3code-mods/loader.log` and have them try it.

`renderer.js` and `style.css` are re-read on every page load. `main.cjs` and `patches.cjs` only take effect after a full restart.

## Finish
Tell the user:
- the mod's name and folder, and what it does;
- which of the four files it uses;
- what you verified and how, and what you couldn't verify;
- that a full T3 restart is needed if `main.cjs` or `patches.cjs` changed;
- any patch that will need updating when T3 updates.

To disable a mod, `touch ~/.t3/mods/<name>/disabled`.
