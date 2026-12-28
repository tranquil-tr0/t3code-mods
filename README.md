# t3code-mods

Modify [T3 Code](https://t3.codes) without maintaining a fork.

Each mod is a small patch. One command gets the source of the T3 version you have, applies your mods and builds the interface, which T3 loads as a [custom frontend](https://t3.codes/docs/custom-frontends).

- **Stays up to date.** The app updates as usual. After an update, T3 shows a notice, and you
  rebuild your mods for the new version.
- **Mods are separate.** Turn each one on or off, or share it as a folder.
- **The app stays working.** If a patch stops fitting, or the result fails the
  type check, you're told what broke and T3 stays on your last good build.
- **Easy to extend.** The repo has skills for making mods, testing them, and
  fixing them after updates.

Mods that need more than the interface can also hook into T3's main process and server, through an
optional [loader](#the-loader).

This assumes `t3code-bin` on the AUR; the build tool and the loader look
for T3 in `/opt/t3code-bin`. If you aren't using t3code from the AUR, you will need to adapt this.

If you want to rework most of T3, use a fork: the more of its code a mod changes, the more often
updates break it.

## Getting started

You need git, Node and pnpm. This installs the example mod, an Environments button in the sidebar:

```sh
git clone https://github.com/tranquil-tr0/t3code-mods && cd t3code-mods
mkdir -p ~/.t3/mods && cp -r examples/env-toggle ~/.t3/mods/
node t3mods.mjs build
```

Then open **View > Use Custom Frontend…** in T3 and paste the path `build` prints. You only do that
once.

## UI mods

A UI mod is a folder in `~/.t3/mods/` with a `source.patch`. It doesn't need the loader.

```sh
node t3mods.mjs build          # T3's source at your installed version + your mods
node t3mods.mjs edit my-mod    # checkout to create or change a mod in
node t3mods.mjs export my-mod  # save the changes as its source.patch
```

T3 reloads by itself when you rebuild. Rebuild after every T3 update: until you do, T3
keeps showing the old UI, with a notice in the corner. If the loader is installed, the notice has a
Rebuild button.

- If a mod doesn't fit, or the build or type check fails, your last working frontend stays in place.
  `--skip-failed` builds without the mods that don't fit.
- `--from owner/repo@ref` builds from a fork, and also accepts a URL or local folder. Only committed
  changes are used. Add `--t3-version` if the ref isn't a release tag.
- Mods apply in name order. A `_` prefix or a file named `disabled` in its folder turns one off. Each patch is saved against plain T3, so
  the others can be turned off; `export` warns when a mod only works on top of another.
- Mods that change the main process or server still need the loader. The notice also says when the
  loader is missing or a mod reports a problem.

### Ready-made add-ons

Add-ons that ship built files instead of source go in a mod folder too: `static/` is copied into
the frontend, and the tags in `head.html` are added to the page's `<head>`. For example, for the
desktop files of a [t3plus](https://github.com/alextyhwang/t3plus) release:

```
~/.t3/mods/t3plus/
  static/t3plus/    the release's t3plus/ folder
  head.html         <link rel="stylesheet" href="/t3plus/content.css" /><script src="/t3plus/content.js"></script>
```

An add-on has T3's full access, so only add ones you trust. To update one, replace its files and
rebuild. To remove it, delete its folder and rebuild.

## Managing mods

With the [loader](#the-loader) installed, **View > Manage Mods…** lists your mods. You can turn them on
or off, or move them to the trash. It says when a change needs a rebuild or a restart. It's part of
the loader and not a mod, so it also works on T3's own UI and when a mod or build is broken.

## The loader

Needed for mods that change T3's main process or server, and for the mod manager. It patches the installed app
(`t3code-bin`) to load them from `~/.t3/mods/`.

### Install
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

<details>
<summary>How it hooks in</summary>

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

## Writing a mod

Tell the clanker to write one: `.agents/skills/t3-mod-create/` is a skill for writing mods with t3code-mods.

After a T3 update, `.agents/skills/t3-mod-check/` covers every installed mod: a trial build for source patches, and `check.mjs` for loader mods.

<details>
<summary>Details for writing by hand, or if you are an agent</summary>

Each folder in `~/.t3/mods/` is one mod (`T3MODS_DIR` overrides the location). To
turn one off, prefix the folder with `_` or put a file named `disabled` in it. A mod can combine these, except `source.patch` with `patches.cjs`.

Built into the interface by `t3mods.mjs build`:

| file           | what it does                      |
|----------------|-----------------------------------|
| `source.patch` | changes T3's source               |
| `static/`      | files copied into the frontend    |
| `head.html`    | tags added to the page's `<head>` |

Run by the loader. For new UI, use `source.patch` instead of the last three:

| file          | runs where                       | when                                 |
|---------------|----------------------------------|--------------------------------------|
| `main.cjs`    | Electron main process            | once, before the app boots           |
| `renderer.js` | T3 page, main world (userscript) | every page load (Ctrl+R reloads it)  |
| `style.css`   | T3 page                          | every page load                      |
| `patches.cjs` | web bundle JS, as it's served    | on each asset load                   |

### Examples

Copy a folder from `examples/` into `~/.t3/mods/` to use it.

The source patches are for T3 Code 0.1.18. Run `node t3mods.mjs build` after copying one.
The loader ones need [the loader](#the-loader) and a full restart of T3.

| example               | kind         | what it does |
|-----------------------|--------------|--------------|
| `bots`                | source patch | Adds a Bots section to the sidebar. A bot is a pinned thread with a role, a face that shows its status and a memory file in `~/.t3/bots/`; the threads it starts are listed under it. That needs T3's thread groups (a Labs beta), which the New bot window offers to turn on. |
| `device-panel`        | source patch | Adds an Active devices button to the sidebar footer. It lists running simulators and emulators and the threads using them, and can shut them down. |
| `env-toggle`          | source patch | Adds an Environments button to the sidebar footer, with an on/off switch per linked environment. |
| `uncommitted-changes` | source patch | Makes Changes in the thread details panel count only uncommitted changes, not the whole branch. |
| `open-in-winc`        | source patch + loader | Adds Winc to the "Open in" editors, for local projects and remote ones over SSH. |
| `activation-token`    | loader       | Temporary, until [T3's own fix](https://github.com/pingdotgg/t3code/pull/64978) is released. On Wayland, lets apps opened from T3 bring their existing window to the front. On niri it needs a `debug` setting, see its [README](examples/activation-token/README.md). |
| `example-mod`         | loader       | Shows the loader API: `api.handle` ↔ `mod.invoke`, `api.onMainWindow`, and all four loader files. |

</details>
