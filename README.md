A fork means maintenance and rebuilding to stay up to date. Mods are easier for small modifications.

# t3code-mods

A mod loader for the T3 Code desktop app (`t3code-bin`, Electron). It loads mods from
`~/.t3/mods/` into T3: main-process hooks, userscripts, custom CSS, and source patches on the
web bundle.

## How it hooks in
<details>

- `tools/patch-asar.cjs` overwrites `apps/desktop/dist-electron/boot.cjs` inside
  `/opt/t3code-bin/resources/app.asar` **in place**, using a stub of the same byte length.
  Nothing is repacked. The stub loads `~/.t3/mod-loader`, a symlink to this repo's `loader/`.
  If that path is missing, it boots the stock app.
- `pacman/t3code-mods.hook` runs the patcher again after every install or upgrade of
  `t3code-bin`. It runs a root-owned copy in `/usr/local/lib/t3code-mods/`, never this repo.
- `loader/index.cjs` installs the hooks (`loader/host.cjs`), then boots the stock `main.cjs`.
  If the mod host throws, the app still starts, just without mods.

Why not the usual `resources/app/` folder trick? This Electron build never looks for it
(checked with strace).

</details>

## Install
```sh
./install.sh     # symlink + hook + patch (asks for sudo)
./uninstall.sh   # remove hook, reinstall stock package (leaves ~/.t3/mods alone)
```

> [!NOTE]
> The install script does a pacman hook and has paths that assume arch linux (or derivatives), which obviously aren't going to work if you aren't on arch, so you'll need to adapt the script, optionally PR. If you are on a derivative and it thinks you aren't, edit the script, pass in a variable, or send a PR.

The loader prints `[t3mods]` lines to T3's terminal output (start `t3code` from a terminal to
see them): which mods loaded, which patches applied, and patches that **didn't** apply. The
last one also shows as a warning in the page's DevTools console. A missed patch means a T3 update changed
the code, and that mod's regex needs updating.

## Writing a mod

Tell the clanker to write one: `.agents/skills/t3-mod-create/` is a skill for writing mods with t3code-mods.

<details>
<summary>Details for writing by hand, or if you are an agent</summary>

Each folder in `~/.t3/mods/` is one mod (`T3MODS_DIR` overrides the location). Prefix a
folder with `_` to disable it. Every file is optional:

| file          | runs where                       | when                                 |
|---------------|----------------------------------|--------------------------------------|
| `main.cjs`    | Electron main process            | once, before the app boots           |
| `renderer.js` | T3 page, main world (userscript) | every page load (Ctrl+R reloads it)  |
| `style.css`   | T3 page                          | every page load                      |
| `patches.cjs` | web bundle JS, as it's served    | on each asset load                   |

### Examples

Copy any folder in `examples/` into `~/.t3/mods/` to use it.

| example         | what it shows |
|-----------------|---------------|
| `example-mod`   | The API: `api.handle` ↔ `mod.invoke`, `api.onMainWindow`, and all four file types. |
| `close-to-tray` | `main.cjs` only. Closing the window hides it to a tray icon; quit from the tray menu. |
| `commit-only`   | `patches.cjs` + `renderer.js`. With uncommitted changes, the main git button is always plain **Commit**, never "Commit & push" or "Commit, push & PR". Those two move to the dropdown instead, and run like the stock button. |
| `pr-draft-page` | A patch, a renderer hook and a main-process handler working together. PR-creating git actions become push-only; once the push lands, the forge's new-PR page opens (GitHub compare, GitLab new MR, `upstream` remote for forks). |
| `env-toggle`    | A patch that exposes T3's internal state (environment catalog, atom registry) to `renderer.js`, plus `style.css`. Adds an Environments button to the sidebar footer with an on/off switch per linked environment. |

The patches in `commit-only`, `pr-draft-page` and `env-toggle` match minified code from T3 Code
0.1.12–0.1.13 and may need updating on later versions; the loader output says when they stop
applying.

</details>
