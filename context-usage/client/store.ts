/**
 * One poller per host for every surface of this plugin. The header item, the popover, the screen
 * and each workspace row badge read the same snapshot, so the daemon sees one agent list request
 * per interval however many workspace rows the sidebar shows.
 */
import { usePaseo } from "@getpaseo/plugin/client";
import { useCallback, useEffect, useSyncExternalStore } from "react";

type Paseo = ReturnType<typeof usePaseo>;

const POLL_MS = 30_000;
const PAGE_LIMIT = 200;
const MAX_PAGES = 5;

export interface ContextRow {
  agentId: string;
  workspaceId: string | null;
  title: string | null;
  workspaceName: string | null;
  used: number | null;
  max: number | null;
  /** 0 to 100, or null when the agent has not reported its context size. */
  pct: number | null;
}

export interface ContextSnapshot {
  rows: readonly ContextRow[];
  loaded: boolean;
  error: string | null;
  fetchedAt: number | null;
}

const EMPTY: ContextSnapshot = { rows: [], loaded: false, error: null, fetchedAt: null };

class ContextStore {
  private snapshot: ContextSnapshot = EMPTY;
  private listeners = new Set<() => void>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private inFlight: Promise<void> | null = null;

  constructor(private readonly paseo: Paseo) {}

  get = (): ContextSnapshot => this.snapshot;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    if (this.listeners.size === 1) this.start();
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0) this.stop();
    };
  };

  refresh = (): Promise<void> => {
    if (this.inFlight) return this.inFlight;
    this.inFlight = this.load()
      .catch((error: unknown) => {
        console.error("[context-usage] agent list failed", error);
        this.set({ ...this.snapshot, loaded: true, error: error instanceof Error ? error.message : String(error) });
      })
      .finally(() => {
        this.inFlight = null;
      });
    return this.inFlight;
  };

  private start() {
    void this.refresh();
    this.timer = setInterval(() => void this.refresh(), POLL_MS);
  }

  private stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private set(next: ContextSnapshot) {
    this.snapshot = next;
    for (const listener of this.listeners) listener();
  }

  private async load() {
    const rows: ContextRow[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < MAX_PAGES; page += 1) {
      const result = await this.paseo.agents.list({
        includeBackground: false,
        filter: { includeArchived: false, includeBackground: false, includeInternal: false },
        page: { limit: PAGE_LIMIT, ...(cursor ? { cursor } : {}) },
      });
      for (const entry of result.entries) {
        const agent = entry.agent;
        if (agent.archivedAt || agent.background || agent.internal) continue;
        const used = agent.lastUsage?.contextWindowUsedTokens;
        const max = agent.lastUsage?.contextWindowMaxTokens;
        const known = typeof used === "number" && typeof max === "number" && max > 0;
        rows.push({
          agentId: agent.id,
          workspaceId: agent.workspaceId ?? null,
          title: agent.title,
          workspaceName: entry.project?.workspaceName ?? null,
          used: known ? used : null,
          max: known ? max : null,
          pct: known ? Math.min(100, (used / max) * 100) : null,
        });
      }
      if (!result.pageInfo.hasMore || !result.pageInfo.nextCursor) break;
      cursor = result.pageInfo.nextCursor;
    }
    rows.sort((a, b) => (b.pct ?? -1) - (a.pct ?? -1) || (b.used ?? -1) - (a.used ?? -1));
    this.set({ rows, loaded: true, error: null, fetchedAt: Date.now() });
  }
}

const stores = new WeakMap<object, ContextStore>();

function storeFor(paseo: Paseo): ContextStore {
  let store = stores.get(paseo);
  if (!store) {
    store = new ContextStore(paseo);
    stores.set(paseo, store);
  }
  return store;
}

/** The shared snapshot for the plugin's host. Pass `refreshOnMount` from surfaces the user opens. */
export function useContextUsage(options: { refreshOnMount?: boolean } = {}) {
  const store = storeFor(usePaseo());
  const snapshot = useSyncExternalStore(store.subscribe, store.get, store.get);
  const { refreshOnMount = false } = options;
  useEffect(() => {
    if (refreshOnMount) void store.refresh();
  }, [store, refreshOnMount]);
  const refresh = useCallback(() => store.refresh(), [store]);
  return { ...snapshot, refresh };
}

export function tone(pct: number | null): "danger" | "warning" | "muted" {
  if (pct === null) return "muted";
  if (pct >= 80) return "danger";
  if (pct >= 50) return "warning";
  return "muted";
}

export function short(tokens: number): string {
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
  if (tokens >= 1_000) return `${Math.round(tokens / 1_000)}k`;
  return String(tokens);
}
