#!/usr/bin/env bash
# Symlink the fish modules into ~/.config/fish/conf.d/ and bin/ executables
# into ~/.local/bin/.
#
# Safe to re-run. Never touches env.local.fish (the untracked machine-local
# layer holding secrets/env vars) and never overwrites a regular file — only
# symlinks are replaced. First-time Bitwarden wrapper setup prompts for server
# URLs and writes them under ~/.config/bw-<profile>/ only.
set -euo pipefail

DOTFILES_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
FISH_CONF_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/fish/conf.d"

mkdir -p "$FISH_CONF_DIR"

for src in "$DOTFILES_DIR"/fish/conf.d/*.fish; do
    name="$(basename "$src")"
    dest="$FISH_CONF_DIR/$name"

    if [ "$name" = "env.local.fish" ]; then
        continue
    fi

    if [ -e "$dest" ] && [ ! -L "$dest" ]; then
        echo "skip: $dest exists and is not a symlink — leaving it alone"
        continue
    fi

    ln -sfv "$src" "$dest"
done

# Executables in bin/ → ~/.local/bin (already on PATH in this setup).
BIN_DEST="${HOME}/.local/bin"
mkdir -p "$BIN_DEST"
for src in "$DOTFILES_DIR"/bin/*; do
    [ -e "$src" ] || continue
    [ -f "$src" ] || continue
    name="$(basename "$src")"
    case "$name" in
        test_*|*.pyc|*.md|bw-profile|herdr-fleet) continue ;;
    esac
    dest="$BIN_DEST/$name"
    if [ -e "$dest" ] && [ ! -L "$dest" ]; then
        echo "skip: $dest exists and is not a symlink — leaving it alone"
        continue
    fi
    chmod +x "$src"
    ln -sfv "$src" "$dest"
done

"$DOTFILES_DIR/install-herdr-fleet.sh"

# Named Bitwarden CLI wrappers. Server URLs are prompted and stored only
# under ~/.config/bw-<profile>/ (untracked).
# shellcheck source=lib/bw-profiles.sh
source "$DOTFILES_DIR/lib/bw-profiles.sh"
bw_profile_configure nihey
bw_profile_configure quickfiller
bw_profile_configure kassellabs
