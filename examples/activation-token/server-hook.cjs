"use strict";
// TEMPORARY MOD, see README.md. Runs inside T3's server process; main.cjs adds it with --require.
const { registerHooks } = require("node:module");
const requestActivationToken = require("./activation-token.cjs");
const [launch] = require("./server-patches.cjs");

globalThis.__t3modsActivationEnv = async () => {
  const token = await requestActivationToken();
  return token ? { XDG_ACTIVATION_TOKEN: token } : {};
};

registerHooks({
  load(url, context, nextLoad) {
    const result = nextLoad(url, context);
    const file = /\/apps\/server\/dist\/([^/]+)$/.exec(url)?.[1];
    if (!file || !launch.file.test(file) || !result.source) return result;
    const source = typeof result.source === "string" ? result.source : Buffer.from(result.source).toString("utf8");
    return { ...result, source: source.replace(launch.find, launch.replace) };
  },
});
