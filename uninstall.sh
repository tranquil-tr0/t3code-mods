#!/usr/bin/env bash
# Removes the hook and restores a stock app.asar by reinstalling the package.
set -euo pipefail
sudo rm -f /etc/pacman.d/hooks/t3code-mods.hook
sudo rm -rf /usr/local/lib/t3code-mods
sudo pacman -S --noconfirm t3code-bin
rm -f "$HOME/.t3/mod-loader"
echo "Your mods in ~/.t3/mods were left in place."
echo "T3 Code restored to stock. Restart it."
