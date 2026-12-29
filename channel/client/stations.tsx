import { useRpc, useWorkspace, useWorkspaces, type WorkspaceRef } from "@getpaseo/plugin/client";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useState } from "react";
import { stationsRpc, type Station } from "../shared/contracts";

/** A workspace as the channel shows it: what Paseo knows, plus whether its app is on air. */
export interface Channel {
  number: number;
  id: string;
  title: string;
  project: string;
  branch: string | null;
  directory: string;
  indicator: string;
  station: Station | null;
}

interface Info {
  id: string;
  title: string;
  project: string;
  branch: string | null;
  directory: string;
  indicator: string;
}

const same = (a: Info | null, b: Info | null) =>
  !!a && !!b && a.title === b.title && a.branch === b.branch && a.directory === b.directory && a.indicator === b.indicator;

/** Reads one workspace's snapshot and reports it up; renders nothing. */
function Probe({ refValue, onInfo }: { refValue: WorkspaceRef; onInfo: (info: Info) => void }) {
  const info = useWorkspace(
    refValue,
    (w): Info => ({
      id: w.id,
      title: w.title ?? w.name,
      project: w.projectDisplayName ?? "",
      branch: w.branch,
      directory: w.directory,
      indicator: w.indicator,
    }),
    same,
  );
  useEffect(() => {
    if (info) onInfo(info);
  }, [info, onInfo]);
  return null;
}

/**
 * Every visible workspace as a channel, live ones first. Returns the probes to mount, which feed
 * workspace snapshots in, and the channels, refreshed every few seconds from the daemon.
 */
export function useChannels(): { probes: React.ReactNode; channels: Channel[] } {
  const refs = useWorkspaces({
    where: (w) => !w.background && !w.archivingAt,
    orderBy: ["createdAt", "desc"],
  });
  const [infos, setInfos] = useState<Map<string, Info>>(new Map());
  const onInfo = useCallback((info: Info) => {
    setInfos((current) => {
      if (same(current.get(info.id) ?? null, info)) return current;
      const next = new Map(current);
      next.set(info.id, info);
      return next;
    });
  }, []);

  const ordered = useMemo(
    () => refs.map((ref) => infos.get(ref.id)).filter((info): info is Info => !!info),
    [refs, infos],
  );
  const targets = useMemo(() => ordered.map(({ id, directory }) => ({ id, directory })), [ordered]);
  const getStations = useRpc(stationsRpc);
  const stations = useQuery({
    queryKey: ["channel-stations", targets],
    queryFn: () => getStations({ targets }),
    enabled: targets.length > 0,
    refetchInterval: 8000,
  });

  const channels = useMemo(() => {
    const byId = new Map((stations.data?.stations ?? []).map((s) => [s.id, s]));
    const all = ordered.map((info) => ({ ...info, station: byId.get(info.id) ?? null }));
    const live = all.filter((c) => c.station?.live);
    const off = all.filter((c) => !c.station?.live);
    return [...live, ...off].map((c, index) => ({ ...c, number: index + 1 }));
  }, [ordered, stations.data]);

  const probes = refs.map((ref) => <Probe key={ref.id} refValue={ref} onInfo={onInfo} />);
  return { probes, channels };
}

/** The summary of every workspace that goes with each question to the channel agent. */
export function describe(channels: Channel[]): string {
  if (channels.length === 0) return "No workspaces.";
  return channels
    .map((c) => {
      const app = c.station?.live ? `app live at ${c.station.origin}` : c.station?.origin ? "app stopped" : "no app";
      return `- CH ${String(c.number).padStart(2, "0")} "${c.title}" — ${c.project || "no project"} · ${c.branch ?? "no branch"} · status ${c.indicator} · ${app} · workspace ${c.id} · ${c.directory}`;
    })
    .join("\n");
}
