/**
 * Where a card's work came from: the workspace it was spawned from.
 */
import type { WorkspaceRef } from "@getpaseo/plugin/client";
import { getPaseoClient } from "@getpaseo/plugin/client";
import { useQuery } from "@tanstack/react-query";

export interface ParentWorkspace {
  hostId: string;
  id: string;
  name: string;
}

/**
 * Read from the daemon's workspace record, whose `parentWorkspaceId` survives the spawning agent
 * being archived (view snapshots only carry the spawning agent).
 */
export function useParentWorkspace(workspace: WorkspaceRef | null) {
  return useQuery({
    queryKey: ["triage-parent", workspace?.key ?? null],
    enabled: !!workspace,
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<ParentWorkspace | null> => {
      const workspaces = getPaseoClient(workspace!.hostId).workspaces;
      const own = await workspaces.ref(workspace!.id).refresh();
      if (!own?.parentWorkspaceId) return null;
      const parent = await workspaces.ref(own.parentWorkspaceId).refresh();
      if (!parent) return null;
      return { hostId: workspace!.hostId, id: parent.id, name: parent.title || parent.name };
    },
  }).data ?? null;
}

/**
 * Messages delivered on the user's side by Paseo or another agent, not typed by the user: a
 * subagent's report (`<agent-message …>`), a system reminder, a slash command's expansion. They
 * open with a markup tag, which a real prompt practically never does.
 */
export function isInjected(text: string): boolean {
  return /^\s*<[a-zA-Z][\w-]*[\s>]/.test(text);
}
