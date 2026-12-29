import { readFile } from "node:fs/promises";
import { connect } from "node:net";
import { join } from "node:path";

// amp-core's `pnpm stack` writes each worktree's stack into a managed block of its `.env`:
// STACK_ORIGIN (https://<name>.localhost:<port>), STACK_WEB_PORT, and the seeded logins.
// Reading it needs no change to amp-core and nothing running.

export interface StackInfo {
  origin: string;
  port: number;
  /** The seeded admin login, for signing in to take screenshots. Never leaves this machine. */
  admin: { email: string; password: string } | null;
}

const ADMIN_EMAIL = "admin@runamp.com";

export async function readStack(directory: string): Promise<StackInfo | null> {
  let text: string;
  try {
    text = await readFile(join(directory, ".env"), "utf8");
  } catch {
    return null;
  }
  const env = new Map<string, string>();
  for (const line of text.split("\n")) {
    const match = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (match) env.set(match[1], match[2].replace(/^["']|["']$/g, ""));
  }
  const origin = env.get("STACK_ORIGIN");
  const port = Number(env.get("STACK_WEB_PORT"));
  if (!origin || !Number.isFinite(port) || port <= 0) return null;
  const password = env.get("SEED_ADMIN_PASSWORD");
  return { origin, port, admin: password ? { email: ADMIN_EMAIL, password } : null };
}

/** Whether something accepts connections on the port, within `timeoutMs`. */
export function isListening(port: number, timeoutMs = 400): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect({ host: "127.0.0.1", port });
    const done = (result: boolean) => {
      socket.destroy();
      resolve(result);
    };
    socket.setTimeout(timeoutMs, () => done(false));
    socket.once("connect", () => done(true));
    socket.once("error", () => done(false));
  });
}
