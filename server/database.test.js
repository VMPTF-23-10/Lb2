import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  createDatabase,
  loadStoreFromDatabase,
  persistStore,
  queryLeaderboard,
  queryMatches
} from "./database.js";
import {
  applyMove,
  createCompletedMatch,
  createDefaultStore,
  createPlayer,
  createRoom,
  updateLeaderboard
} from "./game.js";

let tempDirs = [];

afterEach(async () => {
  await Promise.all(tempDirs.map((dir) => rm(dir, { recursive: true, force: true })));
  tempDirs = [];
});

describe("SQLite persistence", () => {
  it("persists matches, moves, and leaderboard across adapter reloads", async () => {
    const { db, filePath } = await tempDatabase();
    const store = createDefaultStore();
    const alice = createPlayer("alice", "Alice");
    const bob = createPlayer("bob", "Bob");
    const room = createRoom("ROOM1", alice, { oPlayer: bob });

    applyMove(room.game, "alice", 0);
    applyMove(room.game, "bob", 3);
    applyMove(room.game, "alice", 1);
    applyMove(room.game, "bob", 4);
    applyMove(room.game, "alice", 2);

    const completed = createCompletedMatch(room.game);
    store.rooms.ROOM1 = room;
    store.completedMatches.push(completed);
    updateLeaderboard(store.leaderboard, completed);

    persistStore(db, store);
    db.close();

    const reloadedDb = createDatabase(filePath);
    const reloadedStore = loadStoreFromDatabase(reloadedDb);

    expect(reloadedStore.completedMatches[0]).toMatchObject({
      roomCode: "ROOM1",
      winner: "X"
    });
    expect(reloadedStore.completedMatches[0].moveHistory).toHaveLength(5);
    expect(reloadedStore.leaderboard.alice).toMatchObject({
      wins: 1,
      totalGames: 1
    });

    reloadedDb.close();
  });

  it("supports pagination for high-volume match and leaderboard reads", async () => {
    const { db } = await tempDatabase();
    const store = createDefaultStore();

    for (let index = 0; index < 30; index += 1) {
      const x = createPlayer(`x-${index}`, `X ${index}`);
      const o = createPlayer(`o-${index}`, `O ${index}`);
      const room = createRoom(`R${index}`, x, { oPlayer: o });

      applyMove(room.game, x.playerId, 0);
      applyMove(room.game, o.playerId, 3);
      applyMove(room.game, x.playerId, 1);
      applyMove(room.game, o.playerId, 4);
      applyMove(room.game, x.playerId, 2);

      const completed = createCompletedMatch(room.game);
      store.rooms[room.roomCode] = room;
      store.completedMatches.push(completed);
      updateLeaderboard(store.leaderboard, completed);
    }

    persistStore(db, store);

    expect(queryMatches(db, { status: "finished", limit: 10, offset: 10 })).toHaveLength(10);
    expect(queryLeaderboard(db, 5, 0)).toHaveLength(5);

    db.close();
  });
});

async function tempDatabase() {
  const dir = await mkdtemp(path.join(os.tmpdir(), "lab2-sqlite-"));
  tempDirs.push(dir);
  const filePath = path.join(dir, "test.sqlite");
  return { db: createDatabase(filePath), filePath };
}
