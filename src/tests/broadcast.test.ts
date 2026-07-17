import { describe, expect, test } from "bun:test";

import { ServerEventType } from "../models/realtime/event.model";
import { handleBroadcastMessage } from "../realtime/broadcast";

function stubServer() {
  const published: { topic: string; data: string }[] = [];
  return {
    published,
    publish: (topic: string, data: string) => {
      published.push({ topic, data });
      return 1;
    },
  };
}

const muteMessage = JSON.stringify({
  type: ServerEventType.SiteMute,
  topic: "site:3",
  siteId: 3,
  muted: true,
  muteExpiry: 1000,
  userId: 42,
});

const autoEscalateMessage = JSON.stringify({
  type: ServerEventType.SiteAutoEscalate,
  topic: "site:5",
  siteId: 5,
  autoEscalated: true,
  expiresAt: 1751600000000,
  userId: 7,
});

describe("handleBroadcastMessage", () => {
  test("republishes a valid event verbatim to its topic", () => {
    const server = stubServer();
    handleBroadcastMessage(muteMessage, server);
    expect(server.published).toHaveLength(1);
    expect(server.published[0]?.topic).toBe("site:3");
    expect(server.published[0]?.data).toBe(muteMessage);
  });

  test("republishes a valid site auto-escalate event to its topic", () => {
    const server = stubServer();
    handleBroadcastMessage(autoEscalateMessage, server);
    expect(server.published).toHaveLength(1);
    expect(server.published[0]?.topic).toBe("site:5");
    expect(server.published[0]?.data).toBe(autoEscalateMessage);
  });

  test("drops an unparseable message without publishing", () => {
    const server = stubServer();
    handleBroadcastMessage("{not json", server);
    expect(server.published).toHaveLength(0);
  });

  test("drops an event that fails schema validation", () => {
    const server = stubServer();
    handleBroadcastMessage(JSON.stringify({ type: "bogus" }), server);
    expect(server.published).toHaveLength(0);
  });

  test("drops an event with an invalid topic", () => {
    const server = stubServer();
    handleBroadcastMessage(JSON.stringify({ ...JSON.parse(muteMessage), topic: "org:3" }), server);
    expect(server.published).toHaveLength(0);
  });

  test("drops a valid event that has no topic to route on", () => {
    const server = stubServer();
    const connected = JSON.stringify({ type: ServerEventType.Connected, userId: 42, serverTime: 1000, siteCount: 0 });
    handleBroadcastMessage(connected, server);
    expect(server.published).toHaveLength(0);
  });
});
