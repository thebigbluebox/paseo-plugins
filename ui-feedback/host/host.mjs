// Chrome native messaging host. Chrome starts this on demand for each message
// from the extension (only our extension ID may call it), so there is no
// server to run and no token. It finds the Paseo daemon from ~/.paseo/config.json.
//
// stdout is the native messaging channel: never write anything else to it.
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
// Prefer the client bundled inside Paseo.app (run.sh sets PASEO_APP_RESOURCES
// when it launches us on Paseo's own runtime): it always matches the daemon's
// version and needs no npm install. Fall back to host/node_modules otherwise.
async function loadClient() {
  const res = process.env.PASEO_APP_RESOURCES;
  if (res) {
    const base = path.join(res, "app.asar/node_modules/@getpaseo/client/dist");
    return [await import(path.join(base, "index.js")), await import(path.join(base, "daemon-client.js"))];
  }
  return [await import("@getpaseo/client"), await import("@getpaseo/client/internal/daemon-client")];
}
const [{ createPaseoClient }, { DaemonClient }] = await loadClient();

console.log = console.info = console.debug = (...a) => console.error(...a);

const expandHome = (p) => (p.startsWith("~/") ? path.join(os.homedir(), p.slice(2)) : p);
const config = {
  shotsDir: expandHome(process.env.UI_FEEDBACK_SHOTS ?? "~/.paseo-ui-feedback/shots"),
  branchPrefix: process.env.UI_FEEDBACK_BRANCH_PREFIX ?? "ui-feedback/",
};

const httpError = (_status, message) => new Error(message);

// Screenshots are attached to the agent's prompt; the disk copies are a
// fallback, so drop them after a week.
function pruneShots(keepDays = Number(process.env.UI_FEEDBACK_KEEP_DAYS ?? 7)) {
  const cutoff = Date.now() - keepDays * 86_400_000;
  let entries = [];
  try {
    entries = fs.readdirSync(config.shotsDir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    if (!e.isDirectory()) continue;
    const dir = path.join(config.shotsDir, e.name);
    try {
      if (fs.statSync(dir).mtimeMs < cutoff) fs.rmSync(dir, { recursive: true, force: true });
    } catch {}
  }
}

// ---- Find the daemon --------------------------------------------------------

function daemonUrl() {
  if (process.env.PASEO_DAEMON_URL) return process.env.PASEO_DAEMON_URL;
  const home = expandHome(process.env.PASEO_HOME ?? "~/.paseo");
  let listen = "127.0.0.1:6767";
  try {
    listen = JSON.parse(fs.readFileSync(path.join(home, "config.json"), "utf8")).daemon?.listen ?? listen;
  } catch {}
  const m = /^(?:tcp:\/\/)?(\[[^\]]+\]|[^:/]+):(\d+)$/.exec(listen);
  if (!m) throw new Error(`Unsupported daemon.listen "${listen}" in ${home}/config.json; set PASEO_DAEMON_URL`);
  const host = ["0.0.0.0", "[::]", "::"].includes(m[1]) ? "127.0.0.1" : m[1];
  return `ws://${host}:${m[2]}/ws`;
}

let clientPromise = null;
function getClient() {
  const quiet = { debug() {}, info() {}, warn() {}, error: (o, msg) => console.error(msg ?? "", o) };
  clientPromise ??= (async () => {
    const client = createPaseoClient({
      url: daemonUrl(),
      clientId: "paseo-ui-feedback",
      connectTimeoutMs: 8000,
      reconnect: { enabled: false },
      logger: quiet,
    });
    await client.connect();
    return client;
  })();
  return clientPromise;
}

// ---- Choices offered in the extension -------------------------------------

let optionsCache = { at: 0, value: null };
async function listOptions() {
  if (optionsCache.value && Date.now() - optionsCache.at < 60_000) return optionsCache.value;
  const client = await getClient();
  const { projects } = await client.projects.list();
  const { providers } = await client.providers.listAvailable();
  const models = [];
  const modes = {};
  const snapshot = await client.providers.snapshot().catch(() => null);
  for (const { provider, available } of providers) {
    if (!available) continue;
    const entry = snapshot?.entries?.find((e) => (e.provider ?? e.id) === provider);
    if (entry?.modes?.length) {
      modes[provider] = {
        defaultModeId: entry.defaultModeId ?? null,
        modes: entry.modes.map(({ id, label, description }) => ({ id, label, description })),
      };
    }
    const res = await client.providers.listModels(provider).catch(() => null);
    for (const m of res?.models ?? []) {
      models.push({
        id: `${provider}/${m.id}`,
        provider,
        label: providers.filter((p) => p.available).length > 1 ? `${m.label} (${provider})` : m.label,
        isDefault: !!m.isDefault,
        thinkingOptions: (m.thinkingOptions ?? []).map(({ id, label }) => ({ id, label })),
        defaultThinkingOptionId: m.defaultThinkingOptionId ?? null,
      });
    }
  }
  const value = {
    projects: projects
      .filter((p) => p.projectKind === "git" && p.projectRootPath && fs.existsSync(p.projectRootPath))
      .map((p) => ({ id: p.projectId, name: p.projectCustomName || p.projectDisplayName, path: p.projectRootPath }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    models,
    modes,
  };
  optionsCache = { at: Date.now(), value };
  return value;
}

const exec = promisify(execFile);
// Base for the new worktree: the remote's default branch, freshly fetched, the
// same upstream ref the Paseo app defaults to. Local main can be far behind.
// Falls back to a local branch when there's no remote (or the fetch fails).
async function defaultBase(repo) {
  const git = (args, opts = {}) => exec("git", ["-C", repo, ...args], opts).then((r) => r.stdout.trim());
  let remote = "origin";
  let branch = null;
  try {
    const head = await git(["symbolic-ref", "--short", "refs/remotes/origin/HEAD"]); // e.g. origin/main
    [remote, branch] = [head.slice(0, head.indexOf("/")), head.slice(head.indexOf("/") + 1)];
  } catch {
    for (const b of ["main", "master"]) {
      try {
        await git(["rev-parse", "--verify", "--quiet", `refs/remotes/origin/${b}`]);
        branch = b;
        break;
      } catch {}
    }
  }
  if (branch) {
    try {
      await git(["fetch", "--quiet", "--no-tags", remote, branch], { timeout: 30_000 });
    } catch (err) {
      console.error(`git fetch ${remote} ${branch} failed, using last fetched ${remote}/${branch}:`, err.message);
    }
    return `refs/remotes/${remote}/${branch}`;
  }
  for (const b of ["main", "master"]) {
    try {
      await git(["rev-parse", "--verify", "--quiet", `refs/heads/${b}`]);
      return b;
    } catch {}
  }
  return git(["rev-parse", "--abbrev-ref", "HEAD"]);
}

const slugify = (s, max = 40) =>
  s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, max).replace(/-+$/, "") || "feedback";

const stripDataUrl = (s) => s.replace(/^data:[^;]+;base64,/, "");

function titleFrom(comment) {
  const line = comment.trim().split("\n")[0];
  return line.length > 60 ? line.slice(0, 57).trimEnd() + "…" : line;
}

function buildPrompt(fb, shotPaths) {
  const el = fb.element ?? {};
  const lines = [
    `UI feedback on ${fb.url}${fb.pageTitle ? ` ("${fb.pageTitle}")` : ""}.`,
    "",
    "## What's wrong",
    fb.comment.trim(),
    "",
    "## Where",
    `- Page URL: ${fb.url}`,
    `- Viewport: ${fb.viewport.width}×${fb.viewport.height} CSS px @ ${fb.viewport.dpr}x, color scheme: ${fb.viewport.colorScheme}`,
    `- Selected region (CSS px, viewport-relative): x=${Math.round(fb.rect.x)} y=${Math.round(fb.rect.y)} w=${Math.round(fb.rect.width)} h=${Math.round(fb.rect.height)}`,
  ];
  if (el.containerTestIds?.length) lines.push(`- Inside: ${el.containerTestIds.map((t) => `[data-testid="${t}"]`).join(" < ")}`);
  if (el.tight && el.selector) lines.push(`- Element matching the selection: \`${el.selector}\``);
  if (el.components?.length) lines.push(`- React components (innermost first): ${el.components.join(" ← ")}`);
  if (el.text) lines.push(`- Visible text: "${el.text}"`);
  if (el.inside?.length) {
    lines.push("", "Elements inside the selection (data-testid → text):");
    for (const t of el.inside) lines.push(`- \`${t.id}\`${t.text ? ` — "${t.text}"` : ""}`);
  }
  if (el.html) lines.push("", "Element HTML (truncated):", "```html", el.html, "```");
  lines.push(
    "",
    "## Screenshots",
    "Attached: (1) the selected region, (2) the full viewport with the region outlined in red.",
    `Copies on disk: ${shotPaths.join(", ")}`,
    "",
    "## Task",
    "Find the code responsible for this part of the UI and fix the problem described above.",
    "Keep the change focused on this issue. If the intent is ambiguous, pick the most reasonable",
    "interpretation, note the assumption, and proceed. Verify the result (typecheck/tests, and",
    "visually if you can run the app). Summarize what you changed when done.",
  );
  return lines.join("\n");
}

async function handleFeedback(fb) {
  for (const k of ["url", "comment", "rect", "viewport", "crop", "full", "repo", "model"]) {
    if (!fb[k]) throw httpError(400, `missing field: ${k}`);
  }
  const repo = expandHome(fb.repo);
  try {
    await exec("git", ["-C", repo, "rev-parse", "--git-dir"]);
  } catch {
    throw httpError(422, `Not a git repository: ${repo}`);
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const slug = slugify(fb.comment);
  const dir = path.join(config.shotsDir, `${stamp}-${slug}`);
  fs.mkdirSync(dir, { recursive: true });
  const cropPng = stripDataUrl(fb.crop);
  const fullPng = stripDataUrl(fb.full);
  const cropPath = path.join(dir, "region.png");
  const fullPath = path.join(dir, "viewport.png");
  fs.writeFileSync(cropPath, Buffer.from(cropPng, "base64"));
  fs.writeFileSync(fullPath, Buffer.from(fullPng, "base64"));
  fs.writeFileSync(path.join(dir, "feedback.json"), JSON.stringify({ ...fb, crop: undefined, full: undefined }, null, 2));

  const prompt = buildPrompt(fb, [cropPath, fullPath]);
  const title = titleFrom(fb.comment);
  const branchName = `${config.branchPrefix ?? "ui-feedback/"}${slug.slice(0, 32)}-${crypto.randomBytes(2).toString("hex")}`;

  const client = await getClient();
  const workspace = await client.workspaces.create({
    title,
    source: {
      kind: "worktree",
      cwd: repo,
      ...(fb.projectId ? { projectId: fb.projectId } : {}),
      action: "branch-off",
      refName: await defaultBase(repo),
      branchName,
    },
  });
  // Separate step: the SDK's inline `agent` option wants a cwd before the
  // worktree exists; the workspace handle supplies it.
  const agent = await workspace.agents.create({
    title,
    config: {
      provider: fb.model,
      ...(fb.thinkingOptionId ? { thinkingOptionId: fb.thinkingOptionId } : {}),
      ...(fb.modeId ? { modeId: fb.modeId } : {}),
    },
    prompt,
    images: [
      { data: cropPng, mimeType: "image/png" },
      { data: fullPng, mimeType: "image/png" },
    ],
    labels: { source: "ui-feedback" },
  });

  console.log(`→ workspace ${workspace.id} "${title}" on ${branchName}, agent ${agent.id}`);
  return { workspaceId: workspace.id, agentId: agent.id, title, branch: branchName, shots: dir };
}

// ---- Voice: Paseo's own dictation model (same as Cmd+D in the app) --------

const PCM_FORMAT = "audio/pcm;rate=16000;bits=16";

async function transcribe({ pcm }) {
  if (!pcm) throw new Error("no audio");
  const audio = Buffer.from(pcm, "base64");
  const client = new DaemonClient({
    url: daemonUrl(),
    clientId: "paseo-ui-feedback-voice",
    reconnect: { enabled: false },
    logger: { debug() {}, info() {}, warn() {}, error: (o, m) => console.error(m ?? "", o) },
  });
  await client.connect();
  const id = `uifb-${crypto.randomUUID()}`;
  await client.startDictationStream(id, PCM_FORMAT);
  const CHUNK = 32_000; // 1 s of 16 kHz 16-bit mono
  let seq = 0;
  for (let i = 0; i < audio.length; i += CHUNK) {
    client.sendDictationStreamChunk(id, seq++, audio.subarray(i, i + CHUNK).toString("base64"), PCM_FORMAT);
  }
  const { text } = await client.finishDictationStream(id, Math.max(0, seq - 1));
  return { text: text.trim() };
}

// ---- Native messaging I/O ---------------------------------------------------

function readMessage() {
  return new Promise((resolve, reject) => {
    let buf = Buffer.alloc(0);
    process.stdin.on("data", (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      if (buf.length >= 4) {
        const len = buf.readUInt32LE(0);
        if (buf.length >= 4 + len) resolve(JSON.parse(buf.subarray(4, 4 + len).toString("utf8")));
      }
    });
    process.stdin.on("end", () => reject(new Error("stdin closed before a full message arrived")));
  });
}

function writeMessage(msg) {
  const body = Buffer.from(JSON.stringify(msg), "utf8");
  const header = Buffer.alloc(4);
  header.writeUInt32LE(body.length, 0);
  return new Promise((resolve) => process.stdout.write(Buffer.concat([header, body]), resolve));
}

const handlers = {
  options: () => listOptions(),
  feedback: (payload) => handleFeedback(payload),
  transcribe: (payload) => transcribe(payload),
  ping: async () => ({ daemon: daemonUrl() }),
};

let reply;
try {
  const msg = await readMessage();
  const handler = handlers[msg?.type];
  if (!handler) throw new Error(`unknown message type: ${msg?.type}`);
  reply = { ok: true, ...(await handler(msg.payload)) };
} catch (err) {
  console.error(err);
  reply = { ok: false, error: String(err?.message ?? err) };
}
await writeMessage(reply);
pruneShots();
process.exit(0);
