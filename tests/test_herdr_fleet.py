"""Exercise the command against fictional servers and a temporary home."""

import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
COMMAND = ROOT / "bin/herdr-fleet"

FAKE = r'''#!/usr/bin/env python3
import json, os, sys
from pathlib import Path

args = sys.argv[1:]
command = Path(sys.argv[0]).name
with (Path.home() / "calls").open("a") as log:
    print(json.dumps([command, *args]), file=log)
if command == "herdr-group":
    assert args[-1:] == ["--list"]
    if os.getenv("NO_GROUPS"):
        sys.exit(1)
    print("TAB\tGROUP\tDIRECTORY MATCH\tTASK")
    print("w1:t1\tOrbit\t-\tomitted task")
elif args == ["session", "list", "--json"]:
    print(json.dumps({"sessions": [
        {"name": "work", "running": True}, {"name": "asleep", "running": False}
    ]}))
elif args == ["machine", "list", "--json"]:
    print(json.dumps([
        {"label": "Studio", "target": "hidden-target", "enabled": True},
        {"label": "Away", "enabled": True},
        {"label": "Disabled", "enabled": False},
    ]))
else:
    assert args[-2:] == ["api", "snapshot"]
    if len(args) > 2:
        assert "HERDR_SOCKET_PATH" not in os.environ
    if args[1:2] == ["Away"]:
        sys.exit("hidden-target")
    state = "blocked" if args[1:2] == ["Studio"] else "working"
    base = {"workspace_id": "w1", "tab_id": "w1:t1", "cwd": "hidden-folder"}
    print(json.dumps({"result": {"snapshot": {
        "workspaces": [{"workspace_id": "w1", "label": "orbit-web"}],
        "panes": [
            {**base, "agent": "codex", "agent_status": state, "pane_id": "w1:p1",
             "terminal_title_stripped": "\033[31mBuild\npreview\033[0m"},
            {**base, "agent": "claude", "agent_status": "done", "pane_id": "w1:p2"},
            {**base, "agent": "agy", "agent_status": "future", "pane_id": "w1:p3"},
            {**base, "pane_id": "w1:p4"},
        ]
    }}}))
'''


class FleetTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.home = Path(tmp.name)
        self.env = dict(os.environ, HOME=tmp.name, HERDR_SOCKET_PATH="inherited")
        self.env["PATH"] = tmp.name + os.pathsep + self.env["PATH"]
        for name in ("herdr", "herdr-group"):
            path = self.home / name
            path.write_text(FAKE)
            path.chmod(0o700)

    def report(self, *args, code=0):
        result = subprocess.run(
            [COMMAND, "--json", *args], env=self.env, cwd=self.home,
            capture_output=True, text=True, timeout=15,
        )
        self.assertEqual(result.returncode, code, result.stderr)
        for private in ["hidden-target", "hidden-folder", "omitted task"]:
            self.assertNotIn(private, result.stdout + result.stderr)
        return json.loads(result.stdout)

    def calls(self):
        return [json.loads(s) for s in (self.home / "calls").read_text().splitlines()]

    def test_local_privacy_and_states(self):
        result = self.report()
        self.assertNotIn("Build", str(result))
        self.assertEqual(result["counts"], {
            "working": 1, "idle": 0, "blocked": 0, "done": 1, "shell": 1, "unknown": 1,
        })
        self.assertEqual(result["sources"][0]["grouping"], "projects")
        self.assertEqual(self.calls(), [
            ["herdr", "api", "snapshot"], ["herdr-group", "--list"],
        ])

    def test_profiles_preserve_duplicate_ids_and_failed_coverage(self):
        result = self.report("--all", "--titles", "--project", "orbit", code=1)
        self.assertTrue(result["partial"])
        self.assertEqual(result["unavailable"], [{"machine": "Away"}])
        self.assertEqual(result["counts"]["working"], 1)
        self.assertEqual(result["counts"]["blocked"], 1)
        self.assertEqual(result["sources"][0]["session"], "work")
        self.assertEqual(result["sources"][1]["machine"], "Studio")
        for source in result["sources"]:
            row = next(r for r in source["rows"] if r["pane"] == "w1:p1")
            self.assertEqual(row["title"], "Build preview")
        self.assertNotIn("Disabled", str(self.calls()))
        self.assertNotIn("asleep", str(self.calls()))

    def test_workspace_fallback_and_project_filter(self):
        self.env["NO_GROUPS"] = "1"
        report = self.report("--all-local", "--project", "orbit-web")
        self.assertEqual(report["sources"][0]["grouping"], "workspaces")
        self.assertEqual(report["counts"]["working"], 1)
        self.assertNotIn("machine", str(self.calls()))
        self.assertEqual(self.report("--project", "Other")["sources"][0]["rows"], [])

    def test_install_is_repeatable_and_preserves_conflicts(self):
        existing = self.home / ".claude/skills/herdr-fleet"
        existing.mkdir(parents=True)
        for _ in range(2):
            subprocess.run([ROOT / "install-herdr-fleet.sh"], env=self.env,
                           capture_output=True, check=True)
        self.assertFalse(existing.is_symlink())
        for parent in [".agents", ".gemini/antigravity-cli"]:
            skill = self.home / parent / "skills/herdr-fleet/SKILL.md"
            self.assertTrue(skill.samefile(ROOT / "skills/herdr-fleet/SKILL.md"))
        self.assertTrue((self.home / ".local/bin/herdr-fleet").samefile(COMMAND))

    def test_invalid_selector_never_reaches_herdr(self):
        result = subprocess.run([COMMAND, "--machine=--help"], env=self.env,
                                capture_output=True)
        self.assertEqual(result.returncode, 2)
        self.assertFalse((self.home / "calls").exists())
