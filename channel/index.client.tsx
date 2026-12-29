import type { PluginClientContext, PluginSidebarItemProps } from "@getpaseo/plugin/client";
import { SidebarRow } from "@getpaseo/plugin/client/ui";
import { ChannelScreen } from "./client/screen";

function ChannelItem({ currentScreen, openScreen }: PluginSidebarItemProps) {
  return (
    <SidebarRow
      icon="Tv"
      active={currentScreen?.screenId === "channel"}
      onPress={() => openScreen({ screenId: "channel" })}
    />
  );
}

export default function contribute(client: PluginClientContext) {
  const removers = [
    client.addScreen({ id: "channel", title: "Channel", Component: ChannelScreen }),
    client.addSidebarHeaderItem({ id: "channel", title: "Channel", Component: ChannelItem }),
  ];
  return () => {
    for (const remove of removers) remove();
  };
}
