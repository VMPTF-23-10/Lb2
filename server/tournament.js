import { createRoom, GameError, generateId } from "./game.js";

const MAX_PARTICIPANTS = 8;

export function createTournament(name, ownerPlayer) {
  const now = new Date().toISOString();
  const owner = toParticipant(ownerPlayer, 1);

  return {
    id: generateId("tournament"),
    name: normalizeTournamentName(name),
    status: "draft",
    championPlayerId: null,
    participants: [owner],
    rounds: [],
    createdAt: now,
    startedAt: null,
    finishedAt: null
  };
}

export function joinTournament(tournament, player) {
  if (tournament.status !== "draft") {
    throw new GameError("Tournament already started.");
  }

  const existing = tournament.participants.find(
    (participant) => participant.playerId === player.playerId
  );

  if (existing) {
    existing.nickname = player.nickname;
    return tournament;
  }

  if (tournament.participants.length >= MAX_PARTICIPANTS) {
    throw new GameError("Tournament is full.");
  }

  tournament.participants.push(
    toParticipant(player, tournament.participants.length + 1)
  );

  return tournament;
}

export function startTournament(store, tournament, createRoomCode) {
  if (tournament.status !== "draft") {
    throw new GameError("Tournament cannot be started again.");
  }

  if (tournament.participants.length < 2) {
    throw new GameError("At least two participants are required.");
  }

  const now = new Date().toISOString();
  tournament.status = "active";
  tournament.startedAt = now;
  tournament.rounds = [];

  createTournamentRound(store, tournament, tournament.participants, createRoomCode);

  return tournament;
}

export function progressTournamentAfterMatch(store, game, createRoomCode) {
  if (!game.tournamentId || game.status !== "finished") {
    return null;
  }

  const tournament = store.tournaments[game.tournamentId];
  if (!tournament || tournament.status !== "active") {
    return tournament || null;
  }

  const round = tournament.rounds.find((entry) =>
    entry.roomCodes.includes(game.roomCode)
  );

  if (!round) {
    return tournament;
  }

  const winner = game.winner ? game.players[game.winner] : null;
  if (winner && !round.winners.some((entry) => entry.playerId === winner.playerId)) {
    round.winners.push(toParticipant(winner, round.winners.length + 1));
  }

  const allRoundMatchesDone = round.roomCodes.every(
    (roomCode) => store.rooms[roomCode]?.game.status === "finished"
  );

  if (!allRoundMatchesDone) {
    return tournament;
  }

  const nextPlayers = [...round.winners, ...round.byes];
  if (nextPlayers.length <= 1) {
    finishTournament(tournament, nextPlayers[0] || winner || null);
    return tournament;
  }

  createTournamentRound(store, tournament, nextPlayers, createRoomCode);
  return tournament;
}

export function tournamentSummary(tournament) {
  return {
    id: tournament.id,
    name: tournament.name,
    status: tournament.status,
    championPlayerId: tournament.championPlayerId,
    participantsCount: tournament.participants.length,
    maxParticipants: MAX_PARTICIPANTS,
    createdAt: tournament.createdAt,
    startedAt: tournament.startedAt,
    finishedAt: tournament.finishedAt
  };
}

export function publicTournament(tournament) {
  return {
    ...tournament,
    participants: tournament.participants.map((participant) => ({ ...participant })),
    rounds: tournament.rounds.map((round) => ({
      ...round,
      byes: round.byes.map((participant) => ({ ...participant })),
      winners: round.winners.map((participant) => ({ ...participant }))
    }))
  };
}

function createTournamentRound(store, tournament, players, createRoomCode) {
  const roundNumber = tournament.rounds.length + 1;
  const roomCodes = [];
  const byes = [];
  const winners = [];

  for (let index = 0; index < players.length; index += 2) {
    const xPlayer = players[index];
    const oPlayer = players[index + 1];

    if (!oPlayer) {
      byes.push(toParticipant(xPlayer, byes.length + 1));
      continue;
    }

    const roomCode = createRoomCode(store.rooms);
    const room = createRoom(roomCode, xPlayer, {
      oPlayer,
      tournamentId: tournament.id,
      round: roundNumber
    });

    store.rooms[roomCode] = room;
    roomCodes.push(roomCode);
  }

  tournament.rounds.push({
    round: roundNumber,
    roomCodes,
    byes,
    winners
  });

  if (roomCodes.length === 0 && byes.length === 1) {
    finishTournament(tournament, byes[0]);
  }
}

function finishTournament(tournament, champion) {
  const now = new Date().toISOString();
  tournament.status = "finished";
  tournament.championPlayerId = champion?.playerId || null;
  tournament.finishedAt = now;
}

function normalizeTournamentName(value) {
  const name = String(value || "").trim().replace(/\s+/g, " ");
  return name.slice(0, 40) || "Tournament";
}

function toParticipant(player, seed) {
  return {
    playerId: player.playerId,
    nickname: player.nickname,
    seed,
    status: "active"
  };
}
