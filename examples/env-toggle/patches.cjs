"use strict";
// Expose the environment catalog, the presentations atom, the atom registry and runCommand on
// globalThis.__t3mods.envToggle so renderer.js can list environments and switch them on/off
// exactly like the toggle in Settings → Connections (catalog.setEnabled).
// Anchors: the environments hook (catalogValueAtom/networkStatusValueAtom/presentationsAtom),
// then the first `runCommand(registry, settings.updateSettings, {environmentId:...})` call.
module.exports = [
  {
    name: "expose-environment-catalog",
    file: /^useSettings-.*\.js$/,
    find: /(function [\w$]+\(\)\{let [\w$]+=\(0,[\w$]+\.c\)\(\d+\),[\w$]+=[\w$]+\(([\w$]+)\.catalogValueAtom\),[\w$]+=[\w$]+\(\2\.networkStatusValueAtom\),[\w$]+=[\w$]+\(([\w$]+)\.presentationsAtom\)[\s\S]{0,8000}?[^\w$.]([\w$]+)\(([\w$]+),[\w$]+\.updateSettings,\{environmentId:)/,
    replace: "(globalThis.__t3mods??={}).envToggle={catalog:$2,presentations:$3.presentationsAtom,run:$4,registry:$5};$1",
  },
];
