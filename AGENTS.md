# Dotfiles

Keep personal settings and live output outside this checkout. Audit the staged diff for credentials and identifying details before committing.

## Herdr Fleet

The executable in `bin/` links to the TypeScript helper under `skills/herdr-fleet/scripts/`. Keep the helper read-only and dependency-free. Allow only Herdr discovery, snapshot and sidebar group queries. Treat all display strings as untrusted. Omit task titles by default and never emit raw snapshots, connection targets, working directories or command errors.

Use `./install-herdr-fleet.sh` to install just the skill and command. Test with fictional data and a temporary home in `tests/test_herdr_fleet.py`. Run `python3 -m unittest discover -s tests` before committing.
