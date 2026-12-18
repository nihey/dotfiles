# Dotfiles

See [Fish configuration](fish/README.md) for shell setup.

## Herdr Fleet

Run `./install-herdr-fleet.sh` with Node.js 22.18+ and Herdr on your PATH. This links the command into `~/.local/bin` and installs the skill for Codex, Claude Code and Antigravity CLI. Existing destinations are preserved. The full installer includes this step.

Ask an agent “Which Herdr projects need my attention?” or run the command directly.

| Command                                | Scope                                                               |
| -------------------------------------- | ------------------------------------------------------------------- |
| `herdr-fleet`                          | Current session, grouped by project when `herdr-group` is available |
| `herdr-fleet --all-local`              | All running sessions on this computer                               |
| `herdr-fleet --machine Studio`         | The session on a saved Herdr machine                                |
| `herdr-fleet --all --json`             | Running local sessions and enabled saved profiles                   |
| `herdr-fleet --project Orbit --titles` | One project with potentially private task titles                    |

The command reads metadata and writes the report to standard output. It skips terminal history. Project and machine labels appear in local reports. Keep reports private. Unreachable sources produce partial results and exit status 1. Exit status 2 indicates a usage error.
