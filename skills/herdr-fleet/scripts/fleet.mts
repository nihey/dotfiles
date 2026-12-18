#!/usr/bin/env node
import { execFile } from "node:child_process";
import { homedir } from "node:os";
import { parseArgs, promisify, stripVTControlCharacters } from "node:util";

const help = `herdr-fleet [--json] [--titles] [--project NAME]
            [--session NAME | --all-local | --machine LABEL ... | --all]

Read Herdr metadata for the current session. No terminal output or stored reports.
  --session NAME   Inspect one local session
  --all-local      Include all running local sessions
  --machine LABEL  Inspect a saved machine instead of the local session (repeatable)
  --all            Include running local sessions and enabled saved machines
  --project NAME   Match one project, ignoring case
  --titles         Include task titles, which may contain private text
  --json           Output structured data including per-pane status
  --help           Show this help`;

const exec = promisify(execFile);
type Scope = { session?: string; machine?: string };
type Pane = {
  pane_id: string;
  tab_id: string;
  workspace_id: string;
  agent?: string;
  agent_status?: string;
  terminal_title_stripped?: string;
};
type Snapshot = {
  panes: Pane[];
  workspaces: { workspace_id: string; label: string }[];
};
const states = ["blocked", "done", "working", "unknown", "idle", "shell"];
function clean(s: unknown) {
  return typeof s === "string"
    ? stripVTControlCharacters(s)
        .replace(/[\p{Cc}\p{Cf}]/gu, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 160)
    : "";
}
function valid(s: unknown): s is string {
  return typeof s === "string" && !!s && s === clean(s) && !s.startsWith("-");
}

// Never compose a shell command or forward a different session's socket.
async function read(
  bin: "herdr" | "herdr-group",
  args: string[],
  explicit = false,
) {
  const env = { ...process.env };
  if (explicit) {
    for (const key of [
      "HERDR_SOCKET_PATH",
      "HERDR_SESSION",
      "HERDR_WORKSPACE_ID",
      "HERDR_TAB_ID",
      "HERDR_PANE_ID",
    ])
      delete env[key];
  }
  const result = await exec(bin, args, {
    env,
    cwd: homedir(),
    timeout: 7000,
    maxBuffer: 16 * 1024 * 1024,
    killSignal: "SIGKILL",
  });
  return result.stdout;
}

async function groups(scope: Scope) {
  const groups = new Map<string, string>();
  const args = scope.machine
    ? ["--machine", scope.machine]
    : scope.session && scope.session !== "default"
      ? ["--session", scope.session]
      : [];
  try {
    const text = await read(
      "herdr-group",
      [...args, "--list"],
      !!(scope.session || scope.machine),
    );
    const [header, ...lines] = text.split("\n");
    if (header.startsWith("TAB\tGROUP\t"))
      for (const line of lines) {
        const [tab, name] = line.split("\t");
        if (tab && clean(name) && name !== "-") groups.set(tab, clean(name));
      }
  } catch {
    /* The sidebar helper is optional. */
  }
  return groups;
}

async function inspect(scope: Scope, project?: string, titles = false) {
  const prefix = scope.machine
    ? ["--machine", scope.machine]
    : scope.session
      ? ["--session", scope.session]
      : [];
  const json = await read(
    "herdr",
    [...prefix, "api", "snapshot"],
    prefix.length > 0,
  );
  const snap: Snapshot = JSON.parse(json).result.snapshot;
  const spaces = new Map(
    snap.workspaces.map((w) => [w.workspace_id, clean(w.label)]),
  );
  const names = await groups(scope);
  const rows = snap.panes
    .map((p) => {
      const agent = clean(p.agent);
      const status = clean(p.agent_status);
      const state = !agent
        ? "shell"
        : status !== "shell" && states.includes(status)
          ? status
          : "unknown";
      return {
        pane: clean(p.pane_id),
        project:
          names.get(p.tab_id) || spaces.get(p.workspace_id) || "Unlabelled",
        agent,
        state,
        ...(titles && agent ? { title: clean(p.terminal_title_stripped) } : {}),
      };
    })
    .filter(
      (row) => !project || row.project.toLowerCase() === project.toLowerCase(),
    )
    .sort((a, b) => states.indexOf(a.state) - states.indexOf(b.state));
  return { ...scope, grouping: names.size ? "projects" : "workspaces", rows };
}
type Row = Awaited<ReturnType<typeof inspect>>["rows"][number];
function count(rows: Row[]) {
  return Object.fromEntries(
    states.map((state) => [
      state,
      rows.filter((r) => r.state === state).length,
    ]),
  );
}
function summary(rows: Row[]) {
  return (
    Object.entries(count(rows))
      .filter(([, n]) => n)
      .map(([s, n]) => n + " " + s)
      .join(", ") || "No matching panes"
  );
}
async function main() {
  const { values: v } = parseArgs({
    options: {
      json: { type: "boolean" },
      titles: { type: "boolean" },
      project: { type: "string" },
      session: { type: "string" },
      machine: { type: "string", multiple: true },
      "all-local": { type: "boolean" },
      all: { type: "boolean" },
      help: { type: "boolean", short: "h" },
    },
  });
  if (v.help) return console.log(help);
  const machines = new Set(v.machine);
  if (
    [v.all, v["all-local"], v.session !== undefined, machines.size > 0].filter(
      Boolean,
    ).length > 1 ||
    [...machines, v.session, v.project].some(
      (s) => s !== undefined && !valid(s),
    )
  )
    throw new Error();
  const scopes: Scope[] = [];
  const unavailable: Scope[] = [];
  const warnings: string[] = [];
  if (v.all || v["all-local"]) {
    try {
      const { sessions } = JSON.parse(
        await read("herdr", ["session", "list", "--json"]),
      );
      for (const item of sessions)
        if (item.running === true && valid(item.name))
          scopes.push({ session: item.name });
    } catch {
      warnings.push("Local session discovery failed.");
    }
  } else if (!machines.size) scopes.push({ session: v.session });
  if (v.all) {
    try {
      const saved = JSON.parse(
        await read("herdr", ["machine", "list", "--json"]),
      );
      for (const profile of saved)
        if (profile.enabled === true) {
          if (!valid(profile.label) || machines.has(profile.label)) {
            warnings.push("A saved machine label was invalid or ambiguous.");
            continue;
          }
          machines.add(profile.label);
        }
    } catch {
      warnings.push("Saved machine discovery failed.");
    }
  }
  for (const machine of machines) scopes.push({ machine });
  const results = await Promise.allSettled(
    scopes.map((s) => inspect(s, v.project, v.titles)),
  );
  const sources = results.flatMap((res, i) => {
    if (res.status === "fulfilled") return [res.value];
    unavailable.push(scopes[i]);
    return [];
  });
  const rows = sources.flatMap((s) => s.rows);
  const at = new Date().toISOString();
  const partial = unavailable.length > 0 || warnings.length > 0;
  const label = (s: Scope) =>
    s.machine ? "Machine " + s.machine : "Local " + (s.session ?? "current");
  if (v.json)
    console.log(
      JSON.stringify({
        at,
        partial,
        counts: count(rows),
        sources,
        unavailable,
        warnings,
      }),
    );
  else {
    console.log(
      at,
      partial ? "(partial)" : "",
      sources.length ? summary(rows) : "No reachable sessions",
    );
    for (const source of sources) {
      console.log("\n" + label(source) + " · " + source.grouping);
      for (const [project, items] of Map.groupBy(
        source.rows,
        (r) => r.project,
      )) {
        console.log("  " + project + " · " + summary(items));
        for (const row of items)
          if (
            row.agent &&
            (v.titles || !["idle", "working"].includes(row.state))
          )
            console.log(
              "    " +
                [row.state, row.agent, row.pane, row.title]
                  .filter(Boolean)
                  .join(" · "),
            );
      }
    }
    for (const s of unavailable) console.log(label(s) + " unavailable");
    for (const note of warnings) console.log(note);
  }
  if (partial) process.exitCode = 1;
}
main().catch(() => {
  console.error(help);
  process.exitCode = 2;
});
