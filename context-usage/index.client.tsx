import type {
  PluginClientContext,
  PluginHostNavigationActions,
  PluginPopoverProps,
  PluginScreenProps,
  PluginSidebarItemProps,
  PluginWorkspaceRowBadgeItemProps,
} from "@getpaseo/plugin/client";
import { SidebarRow, WorkspaceRowBadge } from "@getpaseo/plugin/client/ui";
import { useEffect, useRef } from "react";
import { Text, View } from "react-native";
import { ContextList, TOP_COUNT } from "./client/list";
import { tone, useContextUsage, type ContextRow } from "./client/store";

const SCREEN_ID = "context";
const HIGH_PCT = 70;
const BADGE_PCT = 50;

/** Popovers are not typed with navigation; use it if the host passes it anyway. */
function navigationOf(props: object): PluginHostNavigationActions | undefined {
  return (props as { navigation?: PluginHostNavigationActions }).navigation;
}

function openParams(row: ContextRow): Record<string, string> {
  return row.workspaceId ? { agentId: row.agentId, workspaceId: row.workspaceId } : { agentId: row.agentId };
}

function ContextPopover(props: PluginPopoverProps) {
  const { theme, layout, close, openScreen } = props;
  return (
    <ContextList
      theme={theme}
      compact={layout.compact}
      limit={TOP_COUNT}
      onOpen={(row) => {
        close();
        const navigation = navigationOf(props);
        if (navigation) navigation.openAgent({ agentId: row.agentId });
        // Popovers cannot navigate to an agent; the screen can, so it opens the agent on arrival.
        else openScreen({ screenId: SCREEN_ID, params: openParams(row) });
      }}
    />
  );
}

function ContextScreen({ theme, layout, params, navigation, openScreen }: PluginScreenProps) {
  const agentId = params.agentId;
  const workspaceId = params.workspaceId;
  const handled = useRef<string | null>(null);
  useEffect(() => {
    const key = agentId ?? workspaceId ?? null;
    if (!navigation || !key || handled.current === key) return;
    handled.current = key;
    if (agentId) navigation.openAgent({ agentId });
    else if (workspaceId) navigation.openWorkspace({ workspaceId });
  }, [navigation, agentId, workspaceId]);
  return (
    <ContextList
      theme={theme}
      compact={layout.compact}
      onOpen={(row) => {
        if (navigation) navigation.openAgent({ agentId: row.agentId });
        else openScreen({ screenId: SCREEN_ID, params: openParams(row) });
      }}
    />
  );
}

function ContextSidebarItem({ theme, currentScreen, openPopover }: PluginSidebarItemProps) {
  const { rows } = useContextUsage();
  const high = rows.filter((row) => row.pct !== null && row.pct >= HIGH_PCT).length;
  return (
    <SidebarRow
      icon="Gauge"
      label="Context"
      active={currentScreen?.screenId === SCREEN_ID}
      onPress={() => openPopover(ContextPopover)}
      trailing={
        high > 0 ? (
          <View accessibilityLabel={`${high} chats at ${HIGH_PCT} percent context or more`}>
            <Text style={{ color: theme.colors.statusWarning, fontSize: theme.fontSize?.sm ?? 12, fontVariant: ["tabular-nums"] }}>
              {high}
            </Text>
          </View>
        ) : undefined
      }
    />
  );
}

function ContextBadge({ workspaceId }: PluginWorkspaceRowBadgeItemProps) {
  const { rows } = useContextUsage();
  let top: number | null = null;
  for (const row of rows) {
    if (row.workspaceId === workspaceId && row.pct !== null && (top === null || row.pct > top)) top = row.pct;
  }
  if (top === null || top < BADGE_PCT) return null;
  const pct = Math.round(top);
  const level = tone(top);
  return (
    <WorkspaceRowBadge
      icon="Gauge"
      label={`${pct}% ctx`}
      tone={level === "muted" ? "muted" : level}
      accessibilityLabel={`Highest chat context ${pct} percent`}
    />
  );
}

export default function contribute(client: PluginClientContext) {
  const removers = [
    client.addScreen({ id: SCREEN_ID, title: "Context usage", Component: ContextScreen }),
    client.addSidebarHeaderItem({ id: "context", title: "Context", Component: ContextSidebarItem }),
    client.addWorkspaceRowBadgeItem({ id: "context", title: "Context usage", icon: "Gauge", Component: ContextBadge }),
  ];
  return () => {
    for (const remove of removers) remove();
  };
}
