import type { PluginServerContext } from "@getpaseo/plugin/server";
import { ask, transcript } from "./server/agent";
import { Capturer } from "./server/capture";
import { isListening, readStack } from "./server/stacks";
import { askRpc, frameRpc, stationsRpc, transcriptRpc } from "./shared/contracts";

const EMPTY = new Uint8Array(0);

export default function contribute(server: PluginServerContext) {
  const capturer = new Capturer();

  server.handle(stationsRpc, async ({ targets }) => {
    const stations = await Promise.all(
      targets.map(async ({ id, directory }) => {
        const stack = await readStack(directory);
        const live = stack ? await isListening(stack.port) : false;
        return { id, origin: stack?.origin ?? null, live, ...capturer.status(id) };
      }),
    );
    return { stations };
  });

  server.handle(frameRpc, async ({ target, maxAgeMs }) => {
    const stack = await readStack(target.directory);
    if (!stack || !(await isListening(stack.port))) return EMPTY;
    return (await capturer.frame(target.id, stack, maxAgeMs)) ?? EMPTY;
  });

  server.handle(askRpc, ({ text, context }, { paseo }) => ask(paseo, text, context));
  server.handle(transcriptRpc, ({ limit }, { paseo }) => transcript(paseo, limit));

  return () => capturer.dispose();
}
