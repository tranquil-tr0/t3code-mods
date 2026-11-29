#!/usr/bin/env bash
# 1. ~/.t3/mod-loader -> this repo's loader/ (what the patched boot stub loads)
# 2. root-owned copy of the patcher + pacman hook, so upgrades get re-patched
# 3. patch the installed app.asar now
set -euo pipefail
repo=$(dirname "$(realpath "$0")")

# pacman hook + /opt/t3code-bin paths only exist on Arch and derivatives
. /etc/os-release 2>/dev/null || true
if [[ " ${ID:-} ${ID_LIKE:-} " != *" arch "* ]]; then
  echo "error: this installer only supports Arch Linux and derivatives (found: ${PRETTY_NAME:-unknown})" >&2
  exit 1
fi

ln -sfnT "$repo/loader" "$HOME/.t3/mod-loader"
mkdir -p "$HOME/.t3/mods"
rm -f "$HOME/.config/t3code-mods"  # old location
echo "linked ~/.t3/mod-loader -> $repo/loader; mods go in ~/.t3/mods"

sudo install -Dm644 "$repo/tools/patch-asar.cjs" /usr/local/lib/t3code-mods/patch-asar.cjs
sudo install -Dm644 "$repo/pacman/t3code-mods.hook" /etc/pacman.d/hooks/t3code-mods.hook
echo "installed pacman hook /etc/pacman.d/hooks/t3code-mods.hook"

sudo env ELECTRON_RUN_AS_NODE=1 ELECTRON_NO_ASAR=1 /opt/t3code-bin/t3code \
  /usr/local/lib/t3code-mods/patch-asar.cjs /opt/t3code-bin/resources/app.asar

echo "Done. Fully quit T3 Code (tray/app menu Quit, not the window X) and start it again."
