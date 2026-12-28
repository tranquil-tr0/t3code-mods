"use strict";
// Runs inside T3's server process (main.cjs adds it with --require) and adds Winc to the
// server's editor table, which is what detects and launches local editors.
// T3 discards this process's output, so main.cjs reports a missing match instead.
const { registerHooks } = require("node:module");
const [editor] = require("./server-patches.cjs");

registerHooks({
  load(url, context, nextLoad) {
    const result = nextLoad(url, context);
    const file = /\/apps\/server\/dist\/([^/]+)$/.exec(url)?.[1];
    if (!file || !editor.file.test(file) || !result.source) return result;
    const source = typeof result.source === "string" ? result.source : Buffer.from(result.source).toString("utf8");
    return { ...result, source: source.replace(editor.find, editor.replace) };
  },
});
