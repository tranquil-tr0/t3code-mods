"use strict";
// Expose the environment catalog, runCommand, the atom registry and the presentations atom on
// globalThis.__t3mods.envToggle so renderer.js can list environments and switch them on/off
// exactly like the toggle in Settings → Connections (catalog.setEnabled).
// All of them are imports of the main chunk, but too far apart for one match, so two patches
// each insert a top-level statement before a top-level function.
const expose = (fields) => `Object.assign((globalThis.__t3mods??={}).envToggle??={},{${fields}});`;
module.exports = [
  {
    // GitHub star prompt: `kk=du(e=>[...e(Hd.catalogValueAtom).entries.keys()]...;function Ik(){...
    //   Ll(_,Rn.updateSettings,{environmentId:...` (Hd catalog, Ll runCommand, _ registry).
    name: "expose-environment-catalog",
    file: /^main-.*\.js$/,
    find: /([^\w$.]([\w$]+)\.catalogValueAtom\)\.entries\.keys\(\)\][\s\S]{0,1000}?;)(function [\w$]+\(\)\{[\s\S]{0,1500}?[^\w$.]([\w$]+)\(([\w$]+),[\w$]+\.updateSettings,\{environmentId:)/,
    replace: `$1${expose("catalog:$2,run:$4,registry:$5")}$3`,
  },
  {
    // Router setup: `function ime(e){let t=Mv(e),n=gJ({environments:()=>[..._.get(As.presentationsAtom)]`
    name: "expose-environment-presentations",
    file: /^main-.*\.js$/,
    find: /(function [\w$]+\([\w$]+\)\{let [\w$]+=[\w$]+\([\w$]+\),[\w$]+=[\w$]+\(\{environments:\(\)=>\[\.\.\.[\w$]+\.get\(([\w$]+)\.presentationsAtom\))/,
    replace: `${expose("presentations:$2.presentationsAtom")}$1`,
  },
];
