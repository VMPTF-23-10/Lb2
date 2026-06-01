import { describe, expect, it } from "vitest";
import { applyMove, createDefaultStore, createPlayer } from "./game.js";
import {
  createTournament,
  joinTournament,
  progressTournamentAfterMatch,
  startTournament
} from "./tournament.js";

describe("tournaments", () => {
  it("creates group matches and advances winners into a final", () => {
    const store = createDefaultStore();
    const players = ["A", "B", "C", "D"].map((name) =>
      createPlayer(`player-${name}`, `Player ${name}`)
    );
    const tournament = createTournament("Lab Cup", players[0]);
    let counter = 0;
    const nextRoomCode = () => `T${(counter += 1)}`;

    for (const player of players.slice(1)) {
      joinTournament(tournament, player);
    }

    store.tournaments[tournament.id] = tournament;
    startTournament(store, tournament, nextRoomCode);

    expect(tournament.status).toBe("active");
    expect(tournament.rounds[0].roomCodes).toHaveLength(2);

    for (const roomCode of tournament.rounds[0].roomCodes) {
      playXWin(store.rooms[roomCode].game);
      progressTournamentAfterMatch(store, store.rooms[roomCode].game, nextRoomCode);
    }

    expect(tournament.rounds[1].roomCodes).toHaveLength(1);

    const finalRoomCode = tournament.rounds[1].roomCodes[0];
    playXWin(store.rooms[finalRoomCode].game);
    progressTournamentAfterMatch(store, store.rooms[finalRoomCode].game, nextRoomCode);

    expect(tournament.status).toBe("finished");
    expect(tournament.championPlayerId).toBeTruthy();
  });
});

function playXWin(game) {
  const x = game.players.X.playerId;
  const o = game.players.O.playerId;

  applyMove(game, x, 0);
  applyMove(game, o, 3);
  applyMove(game, x, 1);
  applyMove(game, o, 4);
  applyMove(game, x, 2);
}
