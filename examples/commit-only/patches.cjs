"use strict";
// 1. With uncommitted changes, the main git button picks Commit / Commit & push / Commit, push & PR.
//    Force the first branch so it is always plain "Commit".
//    Stock:   hasRef ? hasChanges ? (behind || !hasUpstream && !hasRemote) ? COMMIT : (prOpen || x) ? COMMIT_PUSH : COMMIT_PUSH_PR : ...
//    Patched: hasRef ? hasChanges ? (!0 || behind || ...)                  ? COMMIT : ...
// 2. Route the dropdown's item list through a renderer hook, which adds "Commit & push" and
//    "Commit, push & PR" (see renderer.js).
// 3. The dropdown's click handler runs push / create_pr directly and opens the commit dialog for
//    anything else. Make it run any non-commit item's action directly, like the stock main button.
module.exports = [
  {
    name: "main-button-commit-only",
    file: /^ThreadRouteView-.*\.js$/,
    find: /([\w$]+\?[\w$]+\?)([\w$]+\|\|![\w$]+\.hasUpstream&&![\w$]+\?\{label:[\w$]+\([\w$]+\(`Commit`,\{\$context:`verb, git action`\}\)\),disabled:!1,kind:`run_action`,action:`commit`\})/,
    replace: "$1!0||$2",
  },
  {
    name: "menu-items-hook",
    file: /^ThreadRouteView-.*\.js$/,
    // `Ge=iH(Se,Ue,xe,b),Ke=sH(...)`: the menu builder call, right before the main-button builder call.
    find: /([\w$]+)=([\w$]+)\(([\w$]+),([\w$]+),([\w$]+),([\w$]+)\),([\w$]+=[\w$]+\(\3,\4,[\w$]+,\5,\6\),)/,
    replace: "$1=(__m=>globalThis.__t3mods?.gitMenuItems?.(__m,$3,$4,$5)??__m)($2($3,$4,$5,$6)),$7",
  },
  {
    name: "menu-run-action",
    file: /^ThreadRouteView-.*\.js$/,
    find: /([\w$]+)\.dialogAction===`push`\?([\w$]+)\(\{action:`push`\}\):/,
    replace: "$1.dialogAction!==`commit`?$2({action:$1.dialogAction}):",
  },
];
