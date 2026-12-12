export type RealtimeEventType = "queue.updated" | "settings.updated";
export type RealtimeEvent = { type: RealtimeEventType; channelSlug: string; emittedAt: string };

type RealtimeNamespace = {
  idFromName(name: string): unknown;
  get(id: unknown): { fetch(request: Request): Promise<Response> };
};
export type RealtimeBindings = { REALTIME?: RealtimeNamespace };
type Listener = (event: RealtimeEvent) => void;

const listenersByChannel = new Map<string, Set<Listener>>();

export function subscribeNodeChannel(slug: string, listener: Listener) {
  const listeners = listenersByChannel.get(slug) ?? new Set<Listener>();
  listeners.add(listener);
  listenersByChannel.set(slug, listeners);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) listenersByChannel.delete(slug);
  };
}

export function publishNodeChannelEvent(event: RealtimeEvent) {
  for (const listener of [...(listenersByChannel.get(event.channelSlug) ?? [])]) {
    try { listener(event); }
    catch (error) { console.error("Kotacet realtime listener failed:", error); }
  }
}

export async function publishChannelEvent(
  bindings: RealtimeBindings | undefined,
  channelSlug: string,
  type: RealtimeEventType,
) {
  const event: RealtimeEvent = { type, channelSlug, emittedAt: new Date().toISOString() };
  try {
    if (bindings?.REALTIME) {
      const object = bindings.REALTIME.get(bindings.REALTIME.idFromName(channelSlug));
      const response = await object.fetch(new Request("https://realtime.internal/publish", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(event),
      }));
      if (!response.ok) console.error("Kotacet realtime publish failed:", response.status);
      return;
    }
    publishNodeChannelEvent(event);
  } catch (error) {
    console.error("Kotacet realtime publish failed:", error);
  }
}
