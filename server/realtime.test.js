import { createServer } from "node:http";
import { io as Client } from "socket.io-client";
import { afterEach, describe, expect, it } from "vitest";
import { createDefaultStore } from "./game.js";
import { attachRealtime } from "./realtime.js";

let servers = [];

afterEach(async () => {
  await Promise.all(
    servers.map(
      ({ httpServer, ioServer }) =>
        new Promise((resolve) => {
          ioServer.close();
          httpServer.close(resolve);
        })
    )
  );
  servers = [];
});

describe("realtime high-load guards", () => {
  it("rate-limits excessive room creation per socket", async () => {
    const { url } = await startRealtimeServer();
    const socket = Client(url, { transports: ["websocket"] });

    await once(socket, "connect");
    await emitAck(socket, "player:join", {
      playerId: "load-player",
      nickname: "Load Player"
    });

    const replies = [];
    for (let index = 0; index < 5; index += 1) {
      replies.push(await emitAck(socket, "room:create", {}));
    }

    socket.close();

    expect(replies.slice(0, 4).every((reply) => reply.ok)).toBe(true);
    expect(replies[4]).toMatchObject({
      ok: false,
      message: "Too many requests. Try again in a few seconds."
    });
  });
});

async function startRealtimeServer() {
  const store = createDefaultStore();
  const httpServer = createServer();
  const ioServer = attachRealtime(httpServer, store, async () => {});

  await new Promise((resolve) => httpServer.listen(0, "127.0.0.1", resolve));
  servers.push({ httpServer, ioServer });

  const address = httpServer.address();
  return { url: `http://127.0.0.1:${address.port}` };
}

function once(socket, event) {
  return new Promise((resolve) => socket.once(event, resolve));
}

function emitAck(socket, event, payload) {
  return new Promise((resolve) => socket.emit(event, payload, resolve));
}
