// PR-creating git actions become their push-only equivalent; once the push lands, the main
// process opens the forge's "new pull request" page so you write the PR yourself.
const PUSH_ONLY = { create_pr: "push", commit_push_pr: "commit_push" };

globalThis.__t3mods.mapGitAction = (action, cwd) => {
  const replacement = PUSH_ONLY[action];
  if (!replacement) return action;
  mod
    .invoke("open-when-pushed", cwd, { expectNewCommit: action === "commit_push_pr" })
    .then((result) => {
      if (!result.opened) console.warn("[t3mods] pr-draft-page: did not open a PR page:", result.reason);
    })
    .catch((error) => console.error("[t3mods] pr-draft-page failed", error));
  return replacement;
};
