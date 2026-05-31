import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "./app.js";
import {
  applyMove,
  createCompletedMatch,
  createDefaultStore,
  createGame,
  createPlayer,
  updateLeaderboard
} from "./game.js";

function createStoreWithCompletedMatch() {
  const store = createDefaultStore();
  const xPlayer = createPlayer("player-a", "Alice");
  const oPlayer = createPlayer("player-b", "Bob");
  const game = createGame({
    roomCode: "ROOM1",
    xPlayer,
    oPlayer
  });

  applyMove(game, "player-a", 0);
  applyMove(game, "player-b", 3);
  applyMove(game, "player-a", 1);
  applyMove(game, "player-b", 4);
  applyMove(game, "player-a", 2);

  const completed = createCompletedMatch(game);
  store.completedMatches.push(completed);
  updateLeaderboard(store.leaderboard, completed);

  return { store, completed };
}

describe("REST API", () => {
  it("returns health information", async () => {
    const app = createApp(createDefaultStore());

    const response = await request(app).get("/api/health").expect(200);

    expect(response.body).toMatchObject({
      ok: true,
      service: "lab2-tic-tac-toe",
      activeRooms: 0,
      completedMatches: 0
    });
  });

  it("returns leaderboard ordered by score", async () => {
    const { store } = createStoreWithCompletedMatch();
    const app = createApp(store);

    const response = await request(app).get("/api/leaderboard").expect(200);

    expect(response.body.leaderboard[0]).toMatchObject({
      playerId: "player-a",
      nickname: "Alice",
      wins: 1,
      score: 3
    });
  });

  it("returns completed match history", async () => {
    const { store, completed } = createStoreWithCompletedMatch();
    const app = createApp(store);

    const listResponse = await request(app).get("/api/matches").expect(200);
    const detailResponse = await request(app)
      .get(`/api/matches/${completed.id}`)
      .expect(200);

    expect(listResponse.body.completed).toHaveLength(1);
    expect(detailResponse.body.match).toMatchObject({
      id: completed.id,
      roomCode: "ROOM1",
      winner: "X"
    });
  });

  it("returns 404 for unknown match", async () => {
    const app = createApp(createDefaultStore());

    await request(app).get("/api/matches/missing").expect(404);
  });
});
