// Adds "Commit & push" and "Commit, push & PR" to the git dropdown, after "Commit".
// They run like the stock main button: auto-generated message, all changes.
// Shown only when runnable: the stock tooltip for disabled items has no text for them.
// Args: stock items, git status, isBusy, hasPrimaryRemote.
globalThis.__t3mods ??= {};
globalThis.__t3mods.gitMenuItems = (items, status, busy, hasRemote) => {
  if (!hasRemote || busy || !status?.hasWorkingTreeChanges || status.refName === null || status.behindCount > 0) return items;
  const i = items.findIndex((item) => item.id === "commit");
  if (i < 0) return items;
  const extra = [{ id: "commit_push", label: "Commit & push", disabled: false, icon: "push", kind: "open_dialog", dialogAction: "commit_push" }];
  // Like the stock main button: no PR option on the default branch or when a PR is already open.
  if (!status.isDefaultRef && status.pr?.state !== "open") {
    extra.push({ id: "commit_push_pr", label: "Commit, push & PR", disabled: false, icon: "pr", kind: "open_dialog", dialogAction: "commit_push_pr" });
  }
  return [...items.slice(0, i + 1), ...extra, ...items.slice(i + 1)];
};
