import type { PluginScreenProps } from "@getpaseo/plugin/client";
import { useRpc } from "@getpaseo/plugin/client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { Image, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { askRpc, frameRpc, transcriptRpc } from "../shared/contracts";
import { jpegUri } from "./base64";
import { describe, useChannels, type Channel } from "./stations";
import { openExternal } from "./web";

// A TV guide of every workspace's running app. The big "on air" screen rotates through live
// channels; the guide strip below shows every channel with a slower-refreshing thumbnail. Beside
// it (below it on narrow screens), the channel agent answers questions like a master thread.

const ROTATE_MS = 15_000;
const ON_AIR_REFRESH_MS = 4000;
const THUMB_REFRESH_MS = 30_000;

type Colors = PluginScreenProps["theme"]["colors"];

function indicatorColor(indicator: string, colors: Colors): string {
  switch (indicator) {
    case "running":
      return colors.statusSuccess;
    case "needs_input":
    case "attention":
      return colors.statusWarning;
    case "failed":
      return colors.statusDanger;
    default:
      return colors.foregroundMuted;
  }
}

const indicatorLabel: Record<string, string> = {
  running: "working",
  needs_input: "needs you",
  attention: "unread",
  failed: "failed",
  waiting: "background work",
  done: "idle",
};

function useFrame(channel: Channel | null, refreshMs: number) {
  const getFrame = useRpc(frameRpc);
  const live = !!channel?.station?.live;
  return useQuery({
    queryKey: ["channel-frame", channel?.id, refreshMs],
    queryFn: async () => {
      if (!channel) return null;
      const bytes = await getFrame({
        target: { id: channel.id, directory: channel.directory },
        maxAgeMs: Math.max(1000, refreshMs - 1000),
      });
      return bytes.length > 0 ? jpegUri(bytes) : null;
    },
    enabled: live,
    refetchInterval: live ? refreshMs : false,
    placeholderData: (previous) => previous,
  });
}

function NoSignal({ colors, label, size }: { colors: Colors; label: string; size: "big" | "small" }) {
  return (
    <View
      style={{
        flex: 1,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: colors.surface2,
        gap: 6,
      }}
    >
      <Text style={{ color: colors.foregroundMuted, fontSize: size === "big" ? 22 : 12, fontWeight: "700", letterSpacing: 2 }}>
        NO SIGNAL
      </Text>
      <Text style={{ color: colors.foregroundMuted, fontSize: size === "big" ? 13 : 10 }}>{label}</Text>
    </View>
  );
}

function OnAir({
  channel,
  colors,
  compact,
  progress,
  paused,
  onTogglePause,
  onStep,
}: {
  channel: Channel | null;
  colors: Colors;
  compact: boolean;
  progress: number;
  paused: boolean;
  onTogglePause(): void;
  onStep(delta: number): void;
}) {
  const frame = useFrame(channel, ON_AIR_REFRESH_MS);
  const station = channel?.station ?? null;
  const offLabel = !channel
    ? "No workspaces"
    : station?.origin
      ? "The stack is not running"
      : "No app for this workspace";
  return (
    <View style={{ gap: 8 }}>
      <View
        style={{
          aspectRatio: 16 / 10,
          borderRadius: 12,
          overflow: "hidden",
          borderWidth: 1,
          borderColor: colors.border,
          backgroundColor: colors.surface1,
        }}
      >
        {frame.data ? (
          <Image source={{ uri: frame.data }} style={{ flex: 1 }} resizeMode="cover" accessibilityLabel={`Preview of ${channel?.title}`} />
        ) : station?.live ? (
          <NoSignal colors={colors} label={station.error ?? "Tuning in…"} size="big" />
        ) : (
          <NoSignal colors={colors} label={offLabel} size="big" />
        )}
        {channel ? (
          <View style={{ position: "absolute", left: 12, top: 12, flexDirection: "row", gap: 6 }}>
            <View style={{ backgroundColor: colors.surface0, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 3 }}>
              <Text style={{ color: colors.foreground, fontSize: 12, fontWeight: "700" }}>
                CH {String(channel.number).padStart(2, "0")}
              </Text>
            </View>
            {station?.live ? (
              <View style={{ backgroundColor: colors.statusDanger, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 3 }}>
                <Text style={{ color: colors.accentForeground, fontSize: 12, fontWeight: "700" }}>● ON AIR</Text>
              </View>
            ) : null}
          </View>
        ) : null}
      </View>
      <View style={{ height: 3, borderRadius: 2, backgroundColor: colors.surface2, overflow: "hidden" }}>
        <View style={{ width: `${Math.round(progress * 100)}%`, height: 3, backgroundColor: colors.accent }} />
      </View>
      {channel ? (
        <View style={{ flexDirection: compact ? "column" : "row", gap: 8, alignItems: compact ? "flex-start" : "center" }}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={{ color: colors.foreground, fontSize: 17, fontWeight: "600" }} numberOfLines={1}>
              {channel.title}
            </Text>
            <Text style={{ color: colors.foregroundMuted, fontSize: 12 }} numberOfLines={1}>
              <Text style={{ color: indicatorColor(channel.indicator, colors) }}>● </Text>
              {indicatorLabel[channel.indicator] ?? channel.indicator} · {channel.project || "no project"}
              {channel.branch ? ` · ${channel.branch}` : ""}
            </Text>
          </View>
          <View style={{ flexDirection: "row", gap: 6 }}>
            <Button label="◀" title="Previous channel" colors={colors} onPress={() => onStep(-1)} />
            <Button label={paused ? "▶ Play" : "❚❚ Pause"} title={paused ? "Resume rotation" : "Pause rotation"} colors={colors} onPress={onTogglePause} />
            <Button label="▶" title="Next channel" colors={colors} onPress={() => onStep(1)} />
            {station?.live && station.origin ? (
              <Button label="Open live ↗" title="Open the app in your browser" colors={colors} primary onPress={() => void openExternal(station.origin!)} />
            ) : null}
          </View>
        </View>
      ) : null}
    </View>
  );
}

function Button({
  label,
  title,
  colors,
  primary,
  onPress,
  disabled,
}: {
  label: string;
  title: string;
  colors: Colors;
  primary?: boolean;
  onPress(): void;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderRadius: 8,
        backgroundColor: primary ? colors.accent : pressed ? colors.surface2 : colors.surface1,
        borderWidth: 1,
        borderColor: primary ? colors.accent : colors.border,
        opacity: disabled ? 0.5 : 1,
      })}
    >
      <Text style={{ color: primary ? colors.accentForeground : colors.foreground, fontSize: 12, fontWeight: "600" }}>{label}</Text>
    </Pressable>
  );
}

function GuideCard({
  channel,
  colors,
  active,
  onPress,
}: {
  channel: Channel;
  colors: Colors;
  active: boolean;
  onPress(): void;
}) {
  const frame = useFrame(channel, THUMB_REFRESH_MS);
  const live = !!channel.station?.live;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Tune to channel ${channel.number}, ${channel.title}`}
      onPress={onPress}
      style={{
        width: 200,
        borderRadius: 10,
        overflow: "hidden",
        borderWidth: active ? 2 : 1,
        borderColor: active ? colors.accent : colors.border,
        backgroundColor: colors.surface1,
        opacity: live ? 1 : 0.6,
      }}
    >
      <View style={{ height: 116 }}>
        {frame.data ? (
          <Image source={{ uri: frame.data }} style={{ flex: 1 }} resizeMode="cover" />
        ) : (
          <NoSignal colors={colors} label={live ? "Tuning in…" : channel.station?.origin ? "stack off" : "no app"} size="small" />
        )}
      </View>
      <View style={{ padding: 8, gap: 2 }}>
        <Text style={{ color: colors.foregroundMuted, fontSize: 10, fontWeight: "700" }}>
          CH {String(channel.number).padStart(2, "0")}
          <Text style={{ color: indicatorColor(channel.indicator, colors) }}>{"  ●"}</Text>
        </Text>
        <Text style={{ color: colors.foreground, fontSize: 12 }} numberOfLines={1}>
          {channel.title}
        </Text>
      </View>
    </Pressable>
  );
}

function ChannelChat({ channels, colors, compact }: { channels: Channel[]; colors: Colors; compact: boolean }) {
  const getTranscript = useRpc(transcriptRpc);
  const askChannel = useRpc(askRpc);
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState("");
  const scroll = useRef<ScrollView>(null);
  const transcript = useQuery({
    queryKey: ["channel-transcript"],
    queryFn: () => getTranscript({ limit: 40 }),
    refetchInterval: (query) => (query.state.data?.working ? 2500 : 10_000),
  });
  const ask = useMutation({
    mutationFn: (text: string) => askChannel({ text, context: describe(channels) }),
    onSuccess: () => {
      setDraft("");
      void queryClient.invalidateQueries({ queryKey: ["channel-transcript"] });
    },
  });
  const messages = transcript.data?.messages ?? [];
  const working = !!transcript.data?.working || ask.isPending;
  useEffect(() => {
    scroll.current?.scrollToEnd({ animated: true });
  }, [messages.length, working]);
  const send = () => {
    const text = draft.trim();
    if (text && !ask.isPending) ask.mutate(text);
  };
  return (
    <View
      style={{
        flex: compact ? undefined : 1,
        minHeight: compact ? 360 : undefined,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.surface1,
        overflow: "hidden",
      }}
    >
      <View style={{ padding: 12, borderBottomWidth: 1, borderBottomColor: colors.border, gap: 2 }}>
        <Text style={{ color: colors.foreground, fontSize: 14, fontWeight: "600" }}>Channel</Text>
        <Text style={{ color: colors.foregroundMuted, fontSize: 11 }}>
          Ask about progress or design choices across every workspace.
        </Text>
      </View>
      <ScrollView ref={scroll} style={{ flex: 1 }} contentContainerStyle={{ padding: 12, gap: 10 }}>
        {messages.length === 0 && !working ? (
          <Text style={{ color: colors.foregroundMuted, fontSize: 12 }}>
            Try: "What moved today?", "Which workspaces need me?", or "Why does the voice card show the transcript first?"
          </Text>
        ) : null}
        {messages.map((m, index) => (
          <View
            key={`${m.at}-${index}`}
            style={{
              alignSelf: m.role === "you" ? "flex-end" : "flex-start",
              maxWidth: "92%",
              borderRadius: 10,
              padding: 10,
              backgroundColor: m.role === "you" ? colors.surface2 : colors.surface0,
              borderWidth: m.role === "you" ? 0 : 1,
              borderColor: colors.border,
            }}
          >
            <Text style={{ color: colors.foreground, fontSize: 13, lineHeight: 19 }} selectable>
              {m.text}
            </Text>
          </View>
        ))}
        {working ? <Text style={{ color: colors.foregroundMuted, fontSize: 12 }}>Channel is looking into it…</Text> : null}
        {ask.isError ? (
          <Text style={{ color: colors.statusDanger, fontSize: 12 }}>
            Couldn't send: {ask.error instanceof Error ? ask.error.message : String(ask.error)}
          </Text>
        ) : null}
      </ScrollView>
      <View style={{ flexDirection: "row", gap: 8, padding: 10, borderTopWidth: 1, borderTopColor: colors.border }}>
        <TextInput
          value={draft}
          onChangeText={setDraft}
          onSubmitEditing={send}
          placeholder="Ask the channel…"
          placeholderTextColor={colors.foregroundMuted}
          accessibilityLabel="Ask the channel agent"
          returnKeyType="send"
          style={{
            flex: 1,
            color: colors.foreground,
            backgroundColor: colors.surface0,
            borderRadius: 8,
            borderWidth: 1,
            borderColor: colors.border,
            paddingHorizontal: 10,
            paddingVertical: 8,
            fontSize: 13,
          }}
        />
        <Button label="Send" title="Send to the channel agent" colors={colors} primary onPress={send} disabled={!draft.trim() || ask.isPending} />
      </View>
    </View>
  );
}

export function ChannelScreen({ theme, layout }: PluginScreenProps) {
  const colors = theme.colors;
  const compact = layout.compact;
  const { probes, channels } = useChannels();
  const live = useMemo(() => channels.filter((c) => c.station?.live), [channels]);
  const [tunedId, setTunedId] = useState<string | null>(null);
  const [paused, setPaused] = useState(false);
  const [tick, setTick] = useState(0);
  const tunedAt = useRef(Date.now());

  const tuned = channels.find((c) => c.id === tunedId) ?? live[0] ?? channels[0] ?? null;

  const tune = (id: string) => {
    setTunedId(id);
    tunedAt.current = Date.now();
    setTick((t) => t + 1);
  };
  const step = (delta: number) => {
    const ring = live.length > 0 ? live : channels;
    if (ring.length === 0) return;
    const index = Math.max(0, ring.findIndex((c) => c.id === tuned?.id));
    tune(ring[(index + delta + ring.length) % ring.length].id);
  };

  // Rotate through live channels; the progress bar shows time to the next one.
  useEffect(() => {
    const timer = setInterval(() => {
      setTick((t) => t + 1);
      if (!paused && live.length > 1 && Date.now() - tunedAt.current >= ROTATE_MS) step(1);
    }, 250);
    return () => clearInterval(timer);
  });
  void tick;
  const progress = paused || live.length < 2 ? 0 : Math.min(1, (Date.now() - tunedAt.current) / ROTATE_MS);

  return (
    <View style={{ flex: 1, backgroundColor: colors.surface0 }}>
      {probes}
      <ScrollView contentContainerStyle={{ padding: compact ? 12 : 20, gap: 16 }}>
        <View style={{ flexDirection: compact ? "column" : "row", gap: 16, alignItems: "stretch" }}>
          <View style={{ flex: compact ? undefined : 2, gap: 12 }}>
            <View style={{ flexDirection: "row", alignItems: "baseline", gap: 8 }}>
              <Text style={{ color: colors.foreground, fontSize: compact ? 20 : 24, fontWeight: "700" }}>Channel</Text>
              <Text style={{ color: colors.foregroundMuted, fontSize: 12 }}>
                {live.length} on air · {channels.length} workspaces
              </Text>
            </View>
            <OnAir
              channel={tuned}
              colors={colors}
              compact={compact}
              progress={progress}
              paused={paused}
              onTogglePause={() => {
                setPaused((p) => !p);
                tunedAt.current = Date.now();
              }}
              onStep={step}
            />
          </View>
          <View style={{ flex: compact ? undefined : 1, minWidth: compact ? undefined : 320 }}>
            <ChannelChat channels={channels} colors={colors} compact={compact} />
          </View>
        </View>
        <View style={{ gap: 8 }}>
          <Text style={{ color: colors.foregroundMuted, fontSize: 11, fontWeight: "700", letterSpacing: 1 }}>GUIDE</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator contentContainerStyle={{ gap: 10, paddingBottom: 6 }}>
            {channels.map((c) => (
              <GuideCard
                key={c.id}
                channel={c}
                colors={colors}
                active={c.id === tuned?.id}
                onPress={() => {
                  tune(c.id);
                  setPaused(true);
                }}
              />
            ))}
          </ScrollView>
        </View>
      </ScrollView>
    </View>
  );
}
