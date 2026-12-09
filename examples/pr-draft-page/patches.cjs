"use strict";
// Every git action the UI runs goes through one payload builder in the collapsible chunk. Route its
// `action` through the renderer hook so PR-creating actions can be rewritten (see renderer.js).
module.exports = [
  {
    name: "route-git-action",
    file: /^collapsible-.*\.js$/,
    find: /(\{actionId:[\w$]+,cwd:([\w$]+)\.cwd,action:)([\w$]+)\.action,/,
    replace: "$1(globalThis.__t3mods?.mapGitAction?.($3.action,$2.cwd)??$3.action),",
  },
];
