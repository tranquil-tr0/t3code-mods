"use strict";
// Expose the environment catalog, runCommand, the atom registry and the presentations atom on
// globalThis.__t3mods.envToggle so renderer.js can list environments and switch them on/off
// exactly like the toggle in Settings → Connections (catalog.setEnabled).
// All of them are imports of the main chunk, but too far apart for one match, so each patch
// inserts a top-level statement before a top-level function.
const expose = (fields) => `Object.assign((globalThis.__t3mods??={}).envToggle??={},{${fields}});`;
module.exports = [
  {
    // Panel restore: `function B_e(e,t,n){let r=Y.get(Da.catalogValueAtom),...` (Y registry, Da catalog).
    name: "expose-environment-catalog",
    file: /^main-.*\.js$/,
    find: /(function [\w$]+\([\w$]+,[\w$]+,[\w$]+\)\{let [\w$]+=([\w$]+)\.get\(([\w$]+)\.catalogValueAtom\))/,
    replace: `${expose("catalog:$3,registry:$2")}$1`,
  },
  {
    // Browser profile reporting: `function JK(){let e=new Map,...i(Y,bp.reportProfiles,{environmentId:`
    //   (i the imported runCommand).
    name: "expose-environment-run",
    file: /^main-.*\.js$/,
    find: /(function [\w$]+\(\)\{let [\w$]+=new Map,[\s\S]{0,600}?=>([\w$]+)\([\w$]+,[\w$]+\.reportProfiles,\{environmentId:)/,
    replace: `${expose("run:$2")}$1`,
  },
  {
    // Router setup: `function Hye(e,t=Ln){let n=p2(e),r=vH({environments:()=>[...Y.get(me.presentationsAtom)]`
    name: "expose-environment-presentations",
    file: /^main-.*\.js$/,
    find: /(function [\w$]+\([^)]*\)\{let [\w$]+=[\w$]+\([\w$]+\),[\w$]+=[\w$]+\(\{environments:\(\)=>\[\.\.\.[\w$]+\.get\(([\w$]+)\.presentationsAtom\))/,
    replace: `${expose("presentations:$2.presentationsAtom")}$1`,
  },
];
