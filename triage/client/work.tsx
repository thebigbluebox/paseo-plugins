/**
 * The work a card is about, under its title: the branch, the branch's pull request with its CI,
 * conflict and review state, and the size of the change. Read from the workspace Paseo already
 * tracks, so it matches the PR status Paseo shows elsewhere. Each part shows only when it exists.
 */
import type { PluginTheme } from "@getpaseo/plugin";
import { getPaseoClient, openExternalUrl, useWorkspace, type WorkspaceRef } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import { useQuery } from "@tanstack/react-query";
import { Pressable, Text, View } from "react-native";
import { overlay } from "./colors";

type Colors = PluginTheme["colors"];

interface PullRequest {
  number?: number;
  url: string;
  isMerged: boolean;
  isDraft?: boolean;
  state: string;
  mergeable?: "UNKNOWN" | "MERGEABLE" | "CONFLICTING";
  checksStatus?: "success" | "pending" | "none" | "failure";
  reviewDecision?: "pending" | "approved" | "changes_requested" | null;
}

const REFRESH_MS = 60_000;

/** The branch's PR, from the workspace record on its own host. */
function usePullRequest(workspace: WorkspaceRef | null) {
  return useQuery({
    queryKey: ["triage-workspace-pr", workspace?.key ?? null],
    enabled: !!workspace,
    staleTime: REFRESH_MS / 2,
    refetchInterval: REFRESH_MS,
    placeholderData: (previous) => previous,
    queryFn: async (): Promise<PullRequest | null> => {
      const record = await getPaseoClient(workspace!.hostId).workspaces.ref(workspace!.id).refresh();
      const git = (record as { gitRuntime?: { pullRequest?: PullRequest | null } | null } | null)?.gitRuntime;
      return git?.pullRequest ?? null;
    },
  }).data ?? null;
}

function Badge({ icon, text, color }: { icon: string; text?: string; color: string }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 2 }}>
      <Icon name={icon} size={12} color={color} />
      {text ? <Text style={{ color, fontSize: 12 }}>{text}</Text> : null}
    </View>
  );
}

function PullRequestChip({ pr, colors }: { pr: PullRequest; colors: Colors }) {
  const open = !pr.isMerged && pr.state.toUpperCase() === "OPEN";
  const icon = pr.isMerged ? "GitMerge" : !open ? "GitPullRequestClosed" : pr.isDraft ? "GitPullRequestDraft" : "GitPullRequest";
  const stateColor = pr.isMerged
    ? colors.accent
    : !open
      ? colors.statusDanger
      : pr.isDraft
        ? colors.foregroundMuted
        : colors.statusSuccess;
  const word = pr.isMerged ? " Merged" : !open ? " Closed" : pr.isDraft ? " Draft" : "";
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={`Open pull request ${pr.number ?? ""}`}
      onPress={() => void openExternalUrl(pr.url)}
      hitSlop={4}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        paddingHorizontal: 6,
        paddingVertical: 2,
        borderRadius: 6,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: pressed ? overlay(colors.foreground, 0.1) : "transparent",
      })}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 3 }}>
        <Icon name={icon} size={12} color={stateColor} />
        <Text style={{ color: colors.foreground, fontSize: 12 }}>
          #{pr.number}
          {word}
        </Text>
      </View>
      {open ? (
        <>
          {pr.checksStatus === "failure" ? <Badge icon="X" text="CI" color={colors.statusDanger} /> : null}
          {pr.checksStatus === "pending" ? <Badge icon="Clock" text="CI" color={colors.statusWarning} /> : null}
          {pr.checksStatus === "success" ? <Badge icon="Check" color={colors.statusSuccess} /> : null}
          {pr.mergeable === "CONFLICTING" ? <Badge icon="TriangleAlert" text="Conflict" color={colors.statusWarning} /> : null}
          {pr.reviewDecision === "approved" ? <Badge icon="ThumbsUp" color={colors.statusSuccess} /> : null}
          {pr.reviewDecision === "changes_requested" ? (
            <Badge icon="MessageSquareWarning" color={colors.statusWarning} />
          ) : null}
        </>
      ) : null}
    </Pressable>
  );
}

export function WorkLine({ workspace, colors }: { workspace: WorkspaceRef | null; colors: Colors }) {
  const branch = useWorkspace(workspace ?? "", (w) => w.branch);
  const diff = useWorkspace(workspace ?? "", (w) => w.diffStat);
  const pr = usePullRequest(workspace);
  const changed = diff && (diff.additions > 0 || diff.deletions > 0);
  if (!branch && !pr && !changed) return null;
  const muted = { color: colors.foregroundMuted, fontSize: 12 };
  return (
    <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", columnGap: 12, rowGap: 4 }}>
      {branch ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 4, flexShrink: 1 }}>
          <Icon name="GitBranch" size={12} color={colors.foregroundMuted} />
          <Text style={{ ...muted, fontFamily: "Menlo" }} numberOfLines={1}>
            {branch}
          </Text>
        </View>
      ) : null}
      {pr ? <PullRequestChip pr={pr} colors={colors} /> : null}
      {changed ? (
        <Text style={{ fontSize: 12, fontVariant: ["tabular-nums"] }}>
          <Text style={{ color: colors.statusSuccess }}>+{diff.additions}</Text>
          <Text style={{ color: colors.foregroundMuted }}> </Text>
          <Text style={{ color: colors.statusDanger }}>−{diff.deletions}</Text>
        </Text>
      ) : null}
    </View>
  );
}
