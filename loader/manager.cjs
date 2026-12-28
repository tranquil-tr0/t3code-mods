"use strict";
// View > Manage Mods…: turns mods on and off and deletes them. The page side is manager.js.
const fs = require("node:fs");
const path = require("node:path");
const { Menu, MenuItem, shell } = require("electron");
const { FRONTEND_DIR, allMods, findMod, setEnabled } = require("./mods.cjs");

const PAGE_SCRIPT = path.join(__dirname, "manager.js");

function lastBuild() {
  const file = path.join(FRONTEND_DIR, "t3mods/build.json");
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : null;
}

function addMenuItem(menu, click) {
  const submenus = menu.items.map((item) => item.submenu).filter(Boolean);
  const view = submenus.find(({ items }) => items.some((item) => item.role === "togglefullscreen"));
  (view ?? menu).append(new MenuItem({ label: "Manage Mods…", click }));
}

/** `running` are the mods the loader started with. */
module.exports = ({ api, running }) => {
  let window = null;
  api.onMainWindow((main) => (window = main));
  const open = () => {
    if (!window || window.isDestroyed()) return;
    window.show();
    window.webContents
      .executeJavaScript(fs.readFileSync(PAGE_SCRIPT, "utf8"))
      .catch((error) => api.error("the mod manager failed to open", error));
  };

  const setApplicationMenu = Menu.setApplicationMenu.bind(Menu);
  Menu.setApplicationMenu = (menu) => {
    if (menu) addMenuItem(menu, open);
    setApplicationMenu(menu);
  };

  const runningNames = new Set(running.filter((mod) => mod.usesLoader).map((mod) => mod.name));
  const hasRunningCode = (mod) => running.some(({ name, main }) => main && name === mod.name);

  function list() {
    const mods = allMods();
    const build = lastBuild();
    const built = new Set(build?.mods);
    const known = new Set(mods.map((mod) => mod.name));
    const removed = (names) => [...names].filter((name) => !known.has(name));
    const changed = (uses, active) => [
      ...mods.filter((mod) => (mod.enabled && mod[uses]) !== active.has(mod.name)).map((mod) => mod.name),
      ...removed(active),
    ];
    return {
      mods: mods.map((mod) => ({ ...mod, deletable: !hasRunningCode(mod) })),
      rebuild: changed("usesBuild", built),
      restart: changed("usesLoader", runningNames),
      // The Rebuild button builds stock T3, which would replace a frontend built from a fork.
      customSource: build && !build.rebuildCommand ? build.source : null,
      frontendDir: FRONTEND_DIR,
    };
  }

  api.handle("open-manager", open);
  api.handle("list", list);
  api.handle("set-enabled", (name, enabled) => {
    setEnabled(name, enabled);
    return list();
  });
  api.handle("delete", async (name) => {
    const mod = findMod(name);
    if (hasRunningCode(mod)) throw new Error(`${name} is still running. Turn it off and restart T3 before deleting it.`);
    await shell.trashItem(mod.dir);
    return list();
  });
};
