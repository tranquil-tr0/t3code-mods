"use strict";
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");

const run = promisify(execFile);
const POLL_MS = 1000;
const TIMEOUT_MS = 5 * 60 * 1000;

async function git(cwd, ...args) {
  const { stdout } = await run("git", ["-C", cwd, ...args], { timeout: 15_000 });
  return stdout.trim();
}
const gitOrNull = (cwd, ...args) => git(cwd, ...args).catch(() => null);

/** `git@host:owner/repo.git`, `https://host/owner/repo`, `ssh://git@host:22/owner/repo.git` → { host, repo } */
function parseRemote(url) {
  const scp = /^[\w.-]+@([^:/]+):(.+?)(?:\.git)?\/?$/.exec(url);
  if (scp) return { host: scp[1], repo: scp[2] };
  try {
    const parsed = new URL(url);
    return { host: parsed.hostname, repo: parsed.pathname.replace(/^\/+/, "").replace(/(?:\.git)?\/?$/, "") };
  } catch {
    return null;
  }
}

// Keep "/" (nested branch names) and ":" (fork owner prefix) literal, as GitHub expects.
const encodeRef = (ref) => encodeURIComponent(ref).replace(/%2F/g, "/").replace(/%3A/g, ":");

async function defaultBranch(cwd, remote) {
  const local = await gitOrNull(cwd, "symbolic-ref", "--short", `refs/remotes/${remote}/HEAD`);
  if (local) return local.slice(local.indexOf("/") + 1);
  const lsRemote = await gitOrNull(cwd, "ls-remote", "--symref", remote, "HEAD");
  const match = lsRemote && /^ref: refs\/heads\/(\S+)\s+HEAD/m.exec(lsRemote);
  return match ? match[1] : "main";
}

async function newPullRequestUrl(cwd) {
  const upstream = await git(cwd, "rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}");
  const remotes = (await git(cwd, "remote")).split("\n");
  const headRemote = remotes.find((r) => upstream.startsWith(`${r}/`));
  if (!headRemote) throw new Error(`cannot tell which remote ${upstream} belongs to`);
  const headBranch = upstream.slice(headRemote.length + 1);
  // Fork workflow: open the PR against `upstream` when that remote exists.
  const baseRemote = remotes.includes("upstream") ? "upstream" : headRemote;

  const head = parseRemote(await git(cwd, "remote", "get-url", headRemote));
  const base = parseRemote(await git(cwd, "remote", "get-url", baseRemote));
  if (!head || !base) throw new Error("cannot parse remote URL");
  const baseBranch = await defaultBranch(cwd, baseRemote);

  if (base.host.includes("gitlab")) {
    const query = new URLSearchParams({
      "merge_request[source_branch]": headBranch,
      "merge_request[target_branch]": baseBranch,
    });
    return `https://${head.host}/${head.repo}/-/merge_requests/new?${query}`;
  }
  const headSpec = head.repo === base.repo ? headBranch : `${head.repo.split("/")[0]}:${headBranch}`;
  return `https://${base.host}/${base.repo}/compare/${encodeRef(baseBranch)}...${encodeRef(headSpec)}?expand=1`;
}

module.exports = (api) => {
  api.handle("open-when-pushed", async (cwd, { expectNewCommit }) => {
    const startHead = await git(cwd, "rev-parse", "HEAD");
    const deadline = Date.now() + TIMEOUT_MS;
    while (Date.now() < deadline) {
      const head = await gitOrNull(cwd, "rev-parse", "HEAD");
      const pushed = await gitOrNull(cwd, "rev-parse", "@{u}");
      if (head && pushed === head && !(expectNewCommit && head === startHead)) {
        const url = await newPullRequestUrl(cwd);
        api.log(`opening ${url}`);
        await api.electron.shell.openExternal(url);
        return { opened: true, url };
      }
      await new Promise((resolve) => setTimeout(resolve, POLL_MS));
    }
    api.error(`gave up waiting for push in ${cwd}`);
    return { opened: false, reason: "push did not complete within 5 minutes" };
  });
};
