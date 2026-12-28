#!/usr/bin/env bash
# An isolated T3 Code for testing mods: throwaway HOME, own settings, CDP on port 9336.
#   test-instance.sh start [--frontend <folder>] [--mod <loader mod folder>]... [--project <folder>] [-- <launcher>...]
#   test-instance.sh stop
# <launcher> is a command prefix that runs a program on another display. It must stay in the
# foreground until the program exits.
set -euo pipefail
here=$(dirname "$(realpath "$0")")
state=${XDG_RUNTIME_DIR:-/tmp}/t3mods-test-home
port=${CDP_PORT:-9336}

stop() {
  [[ -f $state ]] || { echo "no test instance"; return; }
  local home; home=$(<"$state")
  if [[ -f $home/pid ]]; then
    kill -- -"$(<"$home/pid")" 2>/dev/null || true
    for _ in {1..40}; do pgrep -f "remote-debugging-port=$port" >/dev/null || break; sleep 0.25; done
  fi
  if pgrep -af "remote-debugging-port=$port"; then
    echo "error: these are still running; $home was kept" >&2
    exit 1
  fi
  rm -rf "$home" "$state"
  echo "stopped"
}

start() {
  local frontend="" project="" mods=()
  while (( $# )); do
    case $1 in
      --frontend) frontend=$(realpath "$2"); shift 2 ;;
      --project) project=$(realpath "$2"); shift 2 ;;
      --mod) mods+=("$(realpath "$2")"); shift 2 ;;
      --) shift; break ;;
      *) echo "unknown option $1" >&2; exit 2 ;;
    esac
  done
  if [[ -f $state ]] || pgrep -f "remote-debugging-port=$port" >/dev/null; then
    echo "error: a test instance is already running" >&2
    exit 1
  fi

  local home; home=$(mktemp -d); echo "$home" > "$state"
  mkdir -p "$home/.t3/userdata" "$home/.t3/mods"
  ln -s "$(realpath ~/.t3/mod-loader)" "$home/.t3/mod-loader"
  local mod name
  for mod in "${mods[@]}"; do
    name=$(basename "$mod")
    cp -r "$mod" "$home/.t3/mods/${name#_}"
  done
  if [[ -n $frontend ]]; then
    node -e 'console.log(JSON.stringify({ customFrontend: { directory: process.argv[1] } }))' "$frontend" \
      > "$home/.t3/userdata/desktop-settings.json"
  fi

  local isolated=(env -u T3CODE_HOME -u T3MODS_DIR HOME="$home" XDG_CONFIG_HOME="$home/.config"
    XDG_STATE_HOME="$home/.local/state" XDG_DATA_HOME="$home/.local/share" XDG_CACHE_HOME="$home/.cache")
  setsid -f bash -c 'echo $$ > "$1/pid"; log=$1/out.log; shift; exec "$@" >"$log" 2>&1' _ "$home" \
    "$@" "${isolated[@]}" timeout 1800 /usr/bin/t3code --remote-debugging-port="$port"

  local ready=0
  for _ in {1..60}; do
    if curl -s "localhost:$port/json" | grep -q 't3code://app'; then ready=1; break; fi
    sleep 0.5
  done
  (( ready )) || { echo "error: T3 did not start" >&2; tail -20 "$home/out.log" >&2; exit 1; }

  node "$here/cdp-eval.mjs" '(async () => {
    for (const label of ["Skip for now", "Start without an agent", "Start"]) {
      const find = () => [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === label);
      for (let i = 0; i < 40 && !find(); i++) await new Promise((r) => setTimeout(r, 250));
      if (!find()) throw new Error(`onboarding changed: no "${label}" button`);
      find().click();
    }
    return "past onboarding";
  })()'
  if [[ -n $project ]]; then
    "${isolated[@]}" ELECTRON_RUN_AS_NODE=1 /opt/t3code-bin/t3code \
      /opt/t3code-bin/resources/app.asar/apps/server/dist/bin.mjs project add "$project"
  fi
  [[ -f $home/.t3/userdata/environment-id ]] || { echo "error: T3 is not using $home; stop it now" >&2; exit 1; }
  echo "home: $home"
  grep '\[t3mods\]' "$home/out.log" || true
}

case ${1:-} in
  start) shift; start "$@" ;;
  stop) stop ;;
  *) sed -n '2,7p' "$0"; exit 2 ;;
esac
