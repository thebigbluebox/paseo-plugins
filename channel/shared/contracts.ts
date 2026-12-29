import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

/** A workspace the screen asks about: its id and its folder on the daemon machine. */
const target = z.object({ id: z.string(), directory: z.string() });

export const station = z.object({
  id: z.string(),
  /** The app's address, from the stack's `.env`; null when the workspace has no stack. */
  origin: z.string().nullable(),
  /** Something is listening on the stack's web port. */
  live: z.boolean(),
  /** When the newest captured frame was taken, or null. */
  capturedAt: z.string().nullable(),
  /** Why capture failed last time, if it did. */
  error: z.string().nullable(),
});
export type Station = z.infer<typeof station>;

/** Which workspaces have a running app. Cheap: reads `.env` and checks a port. */
export const stationsRpc = defineRpc({
  name: "channel.stations",
  input: z.object({ targets: z.array(target).max(200) }),
  output: z.object({ stations: z.array(station) }),
});

/**
 * The latest screenshot of one workspace's app as JPEG bytes, captured at most `maxAgeMs` ago.
 * Empty bytes when there is nothing to show.
 */
export const frameRpc = defineRpc({
  name: "channel.frame",
  input: z.object({ target, maxAgeMs: z.number().int().min(1000).max(600_000) }),
  output: z.instanceof(Uint8Array),
});

export const message = z.object({
  role: z.enum(["you", "channel"]),
  text: z.string(),
  at: z.string(),
});
export type Message = z.infer<typeof message>;

export const transcript = z.object({
  agentId: z.string().nullable(),
  /** The channel agent is mid-turn. */
  working: z.boolean(),
  messages: z.array(message),
});
export type Transcript = z.infer<typeof transcript>;

/** Ask the channel agent a question; `context` is a summary of every workspace right now. */
export const askRpc = defineRpc({
  name: "channel.ask",
  input: z.object({ text: z.string().min(1).max(8000), context: z.string().max(60_000) }),
  output: z.object({ agentId: z.string() }),
});

export const transcriptRpc = defineRpc({
  name: "channel.transcript",
  input: z.object({ limit: z.number().int().min(1).max(100) }),
  output: transcript,
});
