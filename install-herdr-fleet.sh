#!/usr/bin/env bash
# Install just the local briefing command and its skill.
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
skill="$root/skills/herdr-fleet"

link_if_free() {
    local src="$1" dest="$2"
    if [ -L "$dest" ] || [ -e "$dest" ]; then
        if [ ! "$src" -ef "$dest" ]; then
            printf 'Skipping existing %s\n' "$dest" >&2
        fi
        return
    fi
    mkdir -p "$(dirname "$dest")"
    ln -s "$src" "$dest"
}

link_if_free "$root/bin/herdr-fleet" "$HOME/.local/bin/herdr-fleet"
for skills in "$HOME/.agents/skills" "$HOME/.claude/skills" "$HOME/.gemini/antigravity-cli/skills"; do
    link_if_free "$skill" "$skills/herdr-fleet"
done
