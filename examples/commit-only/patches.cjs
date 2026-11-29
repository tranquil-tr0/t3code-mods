"use strict";
// With uncommitted changes, the main git button picks Commit / Commit & push / Commit, push & PR.
// Force the first branch so it is always plain "Commit". Push & PR stay in the dropdown.
//
// Stock:   hasRef ? hasChanges ? (behind || !hasUpstream && !hasRemote) ? COMMIT : (prOpen || x) ? COMMIT_PUSH : COMMIT_PUSH_PR : ...
// Patched: hasRef ? hasChanges ? (!0 || behind || ...)                  ? COMMIT : ...
module.exports = [
  {
    name: "main-button-commit-only",
    file: /^ThreadRouteView-.*\.js$/,
    find: /([\w$]+\?[\w$]+\?)([\w$]+\|\|![\w$]+\.hasUpstream&&![\w$]+\?\{label:[\w$]+\([\w$]+\(`Commit`,\{\$context:`verb, git action`\}\)\),disabled:!1,kind:`run_action`,action:`commit`\})/,
    replace: "$1!0||$2",
  },
];
