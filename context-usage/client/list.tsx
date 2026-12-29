import type { PluginTheme } from "@getpaseo/plugin";
import { ScrollView } from "@getpaseo/plugin/client/ui";
import { Pressable, Text, View } from "react-native";
import { short, tone, useContextUsage, type ContextRow } from "./store";

type Colors = PluginTheme["colors"];

export const TOP_COUNT = 15;

export function colorFor(colors: Colors, pct: number | null): string {
  const level = tone(pct);
  if (level === "danger") return colors.statusDanger;
  if (level === "warning") return colors.statusWarning;
  return colors.foregroundMuted;
}

export function ContextList({
  theme,
  compact,
  limit,
  onOpen,
}: {
  theme: PluginTheme;
  compact: boolean;
  limit?: number;
  onOpen(row: ContextRow): void;
}) {
  const { rows, loaded, error, refresh } = useContextUsage({ refreshOnMount: true });
  const colors = theme.colors;
  const small = theme.fontSize?.sm ?? 12;
  const base = theme.fontSize?.base ?? 14;
  const shown = limit ? rows.slice(0, limit) : rows;
  const pad = compact ? 16 : 12;

  return (
    <View style={{ flex: 1, minHeight: 0, backgroundColor: colors.surface0 }}>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          paddingHorizontal: pad,
          paddingVertical: 10,
          borderBottomWidth: 1,
          borderBottomColor: colors.border,
        }}
      >
        <Text style={{ color: colors.foreground, fontSize: base, fontWeight: "600" }}>Context used by chat</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Refresh context usage" onPress={() => void refresh()}>
          <Text style={{ color: colors.foregroundMuted, fontSize: small }}>Refresh</Text>
        </Pressable>
      </View>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingVertical: 4 }}>
        {!loaded ? (
          <Text style={{ color: colors.foregroundMuted, fontSize: small, padding: pad }}>Loading…</Text>
        ) : error && rows.length === 0 ? (
          <Text style={{ color: colors.statusDanger, fontSize: small, padding: pad }}>Could not read agents: {error}</Text>
        ) : shown.length === 0 ? (
          <Text style={{ color: colors.foregroundMuted, fontSize: small, padding: pad }}>No active chats.</Text>
        ) : (
          shown.map((row) => <Row key={row.agentId} row={row} colors={colors} small={small} base={base} pad={pad} onOpen={onOpen} />)
        )}
      </ScrollView>
    </View>
  );
}

function Row({
  row,
  colors,
  small,
  base,
  pad,
  onOpen,
}: {
  row: ContextRow;
  colors: Colors;
  small: number;
  base: number;
  pad: number;
  onOpen(row: ContextRow): void;
}) {
  const color = colorFor(colors, row.pct);
  const title = row.title?.trim() || row.workspaceName || "Untitled chat";
  const amount =
    row.pct === null || row.used === null || row.max === null
      ? "—"
      : `${short(row.used)} / ${short(row.max)} (${Math.round(row.pct)}%)`;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Open ${title}, context ${row.pct === null ? "unknown" : `${Math.round(row.pct)} percent`}`}
      onPress={() => onOpen(row)}
      style={({ pressed }) => ({
        paddingHorizontal: pad,
        paddingVertical: 8,
        backgroundColor: pressed ? colors.surface1 : "transparent",
        gap: 4,
      })}
    >
      <View style={{ flexDirection: "row", alignItems: "baseline", gap: 8 }}>
        <Text numberOfLines={1} style={{ flex: 1, color: colors.foreground, fontSize: base }}>
          {title}
        </Text>
        <Text style={{ color, fontSize: small, fontVariant: ["tabular-nums"] }}>{amount}</Text>
      </View>
      {row.workspaceName && row.workspaceName !== title ? (
        <Text numberOfLines={1} style={{ color: colors.foregroundMuted, fontSize: small }}>
          {row.workspaceName}
        </Text>
      ) : null}
      <View style={{ height: 3, borderRadius: 2, backgroundColor: colors.surface2, overflow: "hidden" }}>
        <View style={{ width: `${row.pct ?? 0}%`, height: 3, backgroundColor: color }} />
      </View>
    </Pressable>
  );
}
