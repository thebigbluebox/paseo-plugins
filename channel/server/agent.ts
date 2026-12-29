import type { PluginHandlerContext } from "@getpaseo/plugin/server";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import type { Message, Transcript } from "../shared/contracts";

// The channel agent: one long-lived background agent the screen talks to, like a master thread.
// Its id is kept in ~/.paseo-channel/state.json so it survives plugin reloads and restarts. It
// runs in ~/.paseo-channel and reads the workspaces through Paseo's own tools, which Paseo gives
// every agent; each question arrives with a fresh summary of every workspace.

type Paseo = PluginHandlerContext["paseo"];

const HOME = join(homedir(), ".paseo-channel");
const STATE = join(HOME, "state.json");
const PROVIDER = "claude/claude-opus-5-5";

const SYSTEM_PROMPT = `You are the Channel: a master thread over all of Tai's Paseo workspaces.
Each message from Tai starts with a "Channel context" block summarising every workspace right now
(title, project, branch, status, and whether its app is live and at what address), then his question.

Answer questions about progress ("what's moving?", "is X done?", "what is blocked?") and about design
choices ("why did the voice cards work this way?", "do these two workspaces conflict?").
- Use the Paseo tools you have (list_agents, get_agent_activity, get_agent_status, list_workspaces,
  inspect_workspace) to read what each workspace's agents did before you answer. Read their
  timelines rather than guessing.
- You may read files and git history in a workspace's folder to check a design detail.
- Do not edit files, run builds, start or archive workspaces, or send prompts to other agents unless
  Tai explicitly asks you to in this conversation.
- Be brief and concrete: name the workspace, what it did, and what is left. Use short paragraphs or a
  few bullets. If you don't know, say what you checked.`;

async function loadAgentId(): Promise<string | null> {
  try {
    return (JSON.parse(await readFile(STATE, "utf8")) as { agentId?: string }).agentId ?? null;
  } catch {
    return null;
  }
}

async function saveAgentId(agentId: string): Promise<void> {
  await mkdir(HOME, { recursive: true });
  await writeFile(STATE, JSON.stringify({ agentId }, null, 2));
}

async function existingAgent(paseo: Paseo) {
  const agentId = await loadAgentId();
  if (!agentId) return null;
  const handle = paseo.agents.ref(agentId);
  const snapshot = await handle.refresh().catch(() => null);
  if (!snapshot || handle.archivedAt) return null;
  return handle;
}

export async function ask(paseo: Paseo, text: string, context: string): Promise<{ agentId: string }> {
  const prompt = `Channel context (${new Date().toLocaleString()}):\n${context}\n\nQuestion from Tai:\n${text}`;
  const current = await existingAgent(paseo);
  if (current) {
    await current.send(prompt);
    return { agentId: current.id };
  }
  await mkdir(HOME, { recursive: true });
  const created = await paseo.agents.create({
    config: { provider: PROVIDER, systemPrompt: SYSTEM_PROMPT },
    cwd: HOME,
    title: "Channel",
    background: true,
    prompt,
  });
  await saveAgentId(created.id);
  return { agentId: created.id };
}

/** Strip the context block from a question, so the transcript shows only what Tai typed. */
function questionOnly(text: string): string {
  const marker = "\n\nQuestion from Tai:\n";
  const index = text.indexOf(marker);
  return index >= 0 ? text.slice(index + marker.length) : text;
}

export async function transcript(paseo: Paseo, limit: number): Promise<Transcript> {
  const handle = await existingAgent(paseo);
  if (!handle) return { agentId: null, working: false, messages: [] };
  const page = await handle.timeline.refetch({ direction: "tail", limit: limit * 6, wholeTurns: true });
  const messages: Message[] = [];
  for (const entry of page.entries) {
    const item = entry.item;
    if (item.type === "user_message") messages.push({ role: "you", text: questionOnly(item.text), at: entry.timestamp });
    else if (item.type === "assistant_message" && item.text.trim())
      messages.push({ role: "channel", text: item.text, at: entry.timestamp });
  }
  return {
    agentId: handle.id,
    working: handle.status === "running" || handle.activeTurn !== null,
    messages: messages.slice(-limit),
  };
}
