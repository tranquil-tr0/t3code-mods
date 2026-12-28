"use strict";
// TEMPORARY MOD, see README.md. Applied by server-hook.cjs, not the loader.
module.exports = [
  {
    // externalLauncher.launchProcess: `{ELECTRON_RUN_AS_NODE:r,...i}=yield*H,a=B(cmd,args,{...,env:{...h(i),...})`.
    // $2 is Effect.promise, taken from the `yield*Me(()=>o(i));if(e===`opened`)` a little before it.
    name: "launch-with-token",
    file: /^externalLauncher-.*\.mjs$/,
    find: /(yield\*([\w$]+)\(\(\)=>[\w$]+\([\w$]+\)\);if\([\w$]+===`opened`\)[\s\S]{0,3000}?`externalLauncher\.launchProcess`\)\(function\*\([\w$]+,[\w$]+\)\{let [\w$]+=yield\*[\w$]+,\{ELECTRON_RUN_AS_NODE:[\w$]+,\.\.\.([\w$]+)\}=yield\*[\w$]+)(,[\w$]+=[\w$]+\([\w$]+\.command,[\w$]+\.args,\{\.\.\.[\w$]+\.options,env:\{\.\.\.[\w$]+\(\3\),)/,
    replace: "$1,t3modsToken=yield*$2(()=>globalThis.__t3modsActivationEnv())$4...t3modsToken,",
  },
];
