import { describe, expect, it, vi } from "vitest";
import { publishChannelEvent, publishNodeChannelEvent, subscribeNodeChannel } from "./realtime";

describe("Node realtime adapter", () => {
  it("broadcasts only to matching channel listeners", async () => {
    const a: string[] = [];
    const b: string[] = [];
    const offA = subscribeNodeChannel("channel-a", (event) => a.push(event.type));
    const offB = subscribeNodeChannel("channel-b", (event) => b.push(event.type));
    await publishChannelEvent(undefined, "channel-a", "queue.updated");
    expect(a).toEqual(["queue.updated"]);
    expect(b).toEqual([]);
    offA();
    offB();
  });

  it("removes empty subscriptions", () => {
    const listener = vi.fn();
    const off = subscribeNodeChannel("cleanup", listener);
    off();
    publishNodeChannelEvent({ type: "queue.updated", channelSlug: "cleanup", emittedAt: new Date().toISOString() });
    expect(listener).not.toHaveBeenCalled();
  });
});
