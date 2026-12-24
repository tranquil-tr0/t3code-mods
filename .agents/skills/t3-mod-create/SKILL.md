---
name: t3-mod-create
description: Create, change or fix a mod for the T3 Code desktop app (tray, buttons, UI tweaks, custom CSS, userscripts, patching T3's behaviour).
---

Create or change a mod for T3 Code. This repo is the mod loader (see its README); mods are separate from it. Each mod is one folder in `~/.t3/mods/<name>/`. Don't put mods in this repo, and don't change the loader unless the mod truly can't be built without it. If it can't, say so and ask first. If the request is beyond what a mod can do at all, say so before writing anything: give a one-line reason why, and what it would take instead (fork T3, an upstream feature request, etc.).

Read `examples/` in this repo before writing a mod. `example-mod` is the API template; `close-to-tray` and `env-toggle` are working mods (main-process only, and patches exposing internal state to a renderer UI).

## Mod anatomy
Folder name = mod name (kebab-case). A folder whose name starts with `_` is disabled. Every file is optional; use the fewest that do the job. The loader decides which mods are enabled and which of these files each one has once, at startup. A file created after T3 started is ignored until the next restart, even `renderer.js` or `style.css`.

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

**`style.css`**: class names are generated Tailwind classes and change between versions. Target `aria-label`, `role`, `data-*` attributes or the text structure. Here and in `renderer.js`, prefer descendant selectors (`a b`) to `a > b` where they're specific enough, because T3 updates add wrapper elements.

**`patches.cjs`**: `module.exports = [{ name, file: /^Chunk-.*\.js$/, find: /regex/, replace: "..." }]`. `file` matches the asset's file name, which has a content hash, so match the stable prefix only. Use patches only when the behaviour can't be reached from the DOM or `main.cjs`. Keep them small: the best patch routes a value through a hook, e.g. `x.action` becomes `(globalThis.__t3mods?.myHook?.(x.action)??x.action)`, so the logic lives in `renderer.js`. The loader prints a warning for any patch that never applied, both to T3's terminal output and to the page's DevTools console, so the user can spot a broken patch without starting T3 from a terminal.

To read or drive T3's internal state (stores, atom registries, commands) from `renderer.js`, expose the objects instead of hooking a value: insert `(globalThis.__t3mods??={}).myThing={store:$2,run:$3};` in front of a top-level `function` declaration. Some rules:
- Put the statement at module top level, not inside a component or hook. Code inside a function only runs when that function is called, e.g. when its component mounts.
- Pick a chunk that loads at startup and already imports everything you need. Imports are in scope everywhere in the module, so a top-level statement can use them.
- Minified names can only be captured within one regex match. If they appear far apart, use one bounded span (`[\s\S]{0,8000}?`) between the anchors and put the whole match back via `$1`.
- `examples/env-toggle` is a working example: it exposes the environment catalog, the atom registry, `runCommand` and the presentations atom from `main-*.js`, split over two patches because the names are too far apart for one match.

**Server patches**: the loader doesn't patch T3's server process. If a mod has to (by wrapping the server's spawn in `main.cjs` and adding a `--require` hook), list the patches in `server-patches.cjs` in the `patches.cjs` format and have the hook read them from there, so `t3-mod-check` can check them. T3 discards the server's output, so report failures from `main.cjs`.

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

The system `grep` rejects large bounded repeats such as `.{400}` ("exceeds complexity limits"). Use `grep -oP`, keep context under about 300 characters, or take a byte range: `o=$(grep -boP 'anchor' f.js | head -1 | cut -d: -f1); dd if=f.js bs=1 skip=$((o-600)) count=1200 2>/dev/null`. To follow a minified import to its source, read the chunk's `import{... as X}from"./other-*.js"` line, then find `<name> as <alias>` in the other chunk's `export{...}`.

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

Create every file the mod will have before launching, even as an empty placeholder (see Mod anatomy). Each shell call starts fresh, so keep the temp HOME and PID in files:
```sh
fh=$(mktemp -d); mkdir -p "$fh/.t3/mods"; echo "$fh" > /tmp/t3mod-test-home
ln -s ~/.t3/mod-loader "$fh/.t3/mod-loader"
cp -r ~/.t3/mods/_<name> "$fh/.t3/mods/<name>"     # only the mod under test, enabled
# own session, so it outlives this shell call; $fh/pid is its process group
HOME=$fh XDG_CONFIG_HOME=$fh/.config XDG_STATE_HOME=$fh/.local/state XDG_DATA_HOME=$fh/.local/share \
  setsid -f sh -c 'echo $$ > "$1/pid"; exec timeout 900 /usr/bin/t3code --remote-debugging-port=9336 >"$1/out.log" 2>&1' sh "$fh"
# wait until the page is up instead of guessing a delay
for i in $(seq 1 60); do curl -s localhost:9336/json | grep -q t3code://app && break; sleep 1; done; sleep 5
grep t3mods "$fh/out.log"
```
Stop it with `fh=$(cat /tmp/t3mod-test-home); kill -- -"$(cat "$fh/pid")"; rm -rf "$fh" /tmp/t3mod-test-home` (the minus kills the whole group), then check `pgrep -af 'remote-debugging-port=933[6]'` prints nothing. Don't use `pkill -f <pattern>`: the pattern also matches the shell running the command, so it kills itself.

- **Loader output:** `grep t3mods "$fh/out.log"` shows the mods loaded, patches applied and errors.
- **Getting past onboarding:** the blank instance opens on the welcome screen, which has no sidebar. Click "Skip for now" (sign-in), "Start without an agent", then "Start", and the normal sidebar appears:
  ```sh
  node $SKILL/cdp-eval.mjs '([...document.querySelectorAll("button")].find(b=>b.textContent.trim()==="Skip for now")?.click(), 1)'
  node $SKILL/cdp-eval.mjs '([...document.querySelectorAll("button")].find(b=>b.textContent.trim()==="Start without an agent")?.click(), 1)'
  node $SKILL/cdp-eval.mjs '([...document.querySelectorAll("button")].filter(b=>b.textContent.trim()==="Start").forEach(b=>b.click()), 1)'
  ```
- **Renderer checks:** `$SKILL` is this skill's folder (`.claude/skills/t3-mod-create` in this repo). `node $SKILL/cdp-eval.mjs '<expression>'` evaluates in the page, awaits promises and prints JSON. `node $SKILL/cdp-shot.mjs out.png [x y w h]` saves a screenshot to read back. Both use port 9336 (override with `CDP_PORT`). Changes to an existing `renderer.js`/`style.css` apply after copying them into `$fh/.t3/mods/<name>/` and running `location.reload()`.
- **Faking data:** to test UI that depends on data the blank instance doesn't have (linked environments, projects, PR state), stub its source from CDP. Replace the store or registry read so it returns fake objects, replace the action so it records its arguments, then check the DOM and take a screenshot. Undo the stubs or reload afterwards. This tests your UI logic, not T3's side, so still have the user try the real action.
- **Window close:** close-the-window behaviour can't be tested with `window.close()` from the page, because that destroys the window without a `close` event. Close it through the window manager instead, finding the window by the test instance's PID. Only ever target the test instance's windows.
- **Beyond the blank instance:** behaviour that needs real projects or threads (git buttons etc.) can't be exercised there. Verify what you can in isolation, enable the mod, then ask the user to fully quit T3 (tray menu Quit, not the window X) and reopen it. To see the loader's output, they need to start `t3code` from a terminal. Then have them try it.

Edits to an existing `renderer.js` or `style.css` take effect on the next page load. Adding either file, enabling or disabling a mod, and any change to `main.cjs` or `patches.cjs` all need a full restart.

## Finish
Tell the user:
- the mod's name and folder, and what it does;
- which of the four files it uses;
- what you verified and how, and what you couldn't verify;
- whether the mod is enabled yet, and that a full T3 restart is needed if `main.cjs` or `patches.cjs` changed;
- any patch that will need updating when T3 updates.
