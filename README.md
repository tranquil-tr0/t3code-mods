# t3code-mods

A mod loader for the T3 Code desktop app (`t3code-bin`, Electron). It loads mods from
`~/.t3/mods/` into T3: main-process hooks, userscripts, custom CSS, and source patches on the
web bundle. The mods themselves aren't part of this repo.

## How it hooks in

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

```sh
./install.sh     # symlink + hook + patch (asks for sudo)
./uninstall.sh   # remove hook, reinstall stock package (leaves ~/.t3/mods alone)
```

The log is at `~/.local/state/t3code-mods/loader.log`. It records which mods loaded, which
patches applied, and patches that **didn't** apply. A missed patch means a T3 update changed
the code, and that mod's regex needs updating.

## Writing a mod

Each folder in `~/.t3/mods/` is one mod (`T3MODS_DIR` overrides the location). Folders
starting with `_` or `.`, or containing a file called `disabled`, are skipped. Every file is
optional:

| file          | runs where                       | when                                 |
|---------------|----------------------------------|--------------------------------------|
| `main.cjs`    | Electron main process            | once, before the app boots           |
| `renderer.js` | T3 page, main world (userscript) | every page load (Ctrl+R reloads it)  |
| `style.css`   | T3 page                          | every page load                      |
| `patches.cjs` | web bundle JS, as it's served    | on each asset load                   |

## Examples

Copy any folder in `examples/` into `~/.t3/mods/` to use it.

| example         | what it shows |
|-----------------|---------------|
| `example-mod`   | The API: `api.handle` ↔ `mod.invoke`, `api.onMainWindow`, and all four file types. |
| `close-to-tray` | `main.cjs` only. Closing the window hides it to a tray icon; quit from the tray menu. |
| `commit-only`   | `patches.cjs` only. With uncommitted changes, the main git button is always plain **Commit**, never "Commit & push" or "Commit, push & PR". |
| `pr-draft-page` | A patch, a renderer hook and a main-process handler working together. PR-creating git actions become push-only; once the push lands, the forge's new-PR page opens (GitHub compare, GitLab new MR, `upstream` remote for forks). |

The patches in `commit-only` and `pr-draft-page` match minified code from T3 Code
0.1.12–0.1.13 and may need updating on later versions; the loader log says when they stop
applying.

## Skill

`.agents/skills/t3-mod-create/` is a project skill (Claude reads it through the
`.claude/skills` symlink) for writing mods. Ask an agent in this
project to "mod create".
