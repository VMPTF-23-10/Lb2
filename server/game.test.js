import { describe, expect, it } from "vitest";
import {
  applyMove,
  createGame,
  createPlayer,
  detectWinner,
  isDraw,
  resignGame,
  updateLeaderboard,
  createCompletedMatch
} from "./game.js";

const alice = createPlayer("player-a", "Alice");
const bob = createPlayer("player-b", "Bob");

function createStartedGame() {
  return createGame({
    roomCode: "ROOM1",
    xPlayer: alice,
    oPlayer: bob
  });
}

describe("game rules", () => {
  it("detects a winning line", () => {
    const game = createStartedGame();

    applyMove(game, "player-a", 0);
    applyMove(game, "player-b", 3);
    applyMove(game, "player-a", 1);
    applyMove(game, "player-b", 4);
    applyMove(game, "player-a", 2);

    expect(detectWinner(game.board)).toBe("X");
    expect(game.status).toBe("finished");
    expect(game.result).toBe("win");
    expect(game.winner).toBe("X");
  });

  it("detects a draw", () => {
    const game = createStartedGame();
    const moves = [0, 1, 2, 4, 3, 5, 7, 6, 8];

    for (const [turn, cell] of moves.entries()) {
      applyMove(game, turn % 2 === 0 ? "player-a" : "player-b", cell);
    }

    expect(isDraw(game.board)).toBe(true);
    expect(game.status).toBe("finished");
    expect(game.result).toBe("draw");
    expect(game.winner).toBeNull();
  });

  it("rejects moves into occupied cells", () => {
    const game = createStartedGame();

    applyMove(game, "player-a", 0);

    expect(() => applyMove(game, "player-b", 0)).toThrow(
      "This cell is already occupied."
    );
  });

  it("rejects moves out of turn", () => {
    const game = createStartedGame();

    expect(() => applyMove(game, "player-b", 0)).toThrow("It is not your turn.");
  });

  it("finishes a game after resignation", () => {
    const game = createStartedGame();

    resignGame(game, "player-b");

    expect(game.status).toBe("finished");
    expect(game.result).toBe("resign");
    expect(game.winner).toBe("X");
  });
});

describe("leaderboard", () => {
  it("updates score after a completed match", () => {
    const game = createStartedGame();
    const leaderboard = {};

    applyMove(game, "player-a", 0);
    applyMove(game, "player-b", 3);
    applyMove(game, "player-a", 1);
    applyMove(game, "player-b", 4);
    applyMove(game, "player-a", 2);
    updateLeaderboard(leaderboard, createCompletedMatch(game));

    expect(leaderboard["player-a"]).toMatchObject({
      nickname: "Alice",
      wins: 1,
      losses: 0,
      totalGames: 1
    });
    expect(leaderboard["player-b"]).toMatchObject({
      nickname: "Bob",
      wins: 0,
      losses: 1,
      totalGames: 1
    });
  });
});
