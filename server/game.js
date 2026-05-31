export const WIN_PATTERNS = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
  [0, 3, 6],
  [1, 4, 7],
  [2, 5, 8],
  [0, 4, 8],
  [2, 4, 6]
];

export class GameError extends Error {
  constructor(message) {
    super(message);
    this.name = "GameError";
  }
}

export function normalizeNickname(value) {
  const nickname = String(value || "").trim().replace(/\s+/g, " ");
  return nickname.slice(0, 24) || "Player";
}

export function createPlayer(playerId, nickname) {
  const safeId = String(playerId || "").trim();

  if (!safeId) {
    throw new GameError("Player id is required.");
  }

  return {
    playerId: safeId,
    nickname: normalizeNickname(nickname)
  };
}

export function createDefaultStore() {
  return {
    rooms: {},
    completedMatches: [],
    leaderboard: {}
  };
}

export function generateId(prefix = "id") {
  const random = Math.random().toString(36).slice(2, 9);
  return `${prefix}_${Date.now().toString(36)}_${random}`;
}

export function createRoom(roomCode, hostPlayer, options = {}) {
  const now = new Date().toISOString();

  return {
    roomCode,
    spectators: [],
    createdAt: now,
    updatedAt: now,
    game: createGame({
      roomCode,
      round: options.round || 1,
      xPlayer: hostPlayer,
      oPlayer: options.oPlayer || null,
      tournamentId: options.tournamentId || null
    })
  };
}

export function createGame({
  roomCode,
  round = 1,
  xPlayer,
  oPlayer = null,
  tournamentId = null
}) {
  const now = new Date().toISOString();

  return {
    id: generateId("match"),
    roomCode,
    tournamentId,
    round,
    board: Array(9).fill(null),
    players: {
      X: toSeat(xPlayer, "X"),
      O: oPlayer ? toSeat(oPlayer, "O") : null
    },
    status: oPlayer ? "playing" : "waiting",
    currentTurn: "X",
    winner: null,
    result: null,
    moveHistory: [],
    createdAt: now,
    updatedAt: now,
    finishedAt: null
  };
}

export function attachPlayerToRoom(room, player) {
  const existingSymbol = getPlayerSymbol(room.game, player.playerId);

  room.updatedAt = new Date().toISOString();

  if (existingSymbol) {
    room.game.players[existingSymbol].nickname = player.nickname;
    return { role: "player", symbol: existingSymbol, room };
  }

  if (!room.game.players.O) {
    room.game.players.O = toSeat(player, "O");
    if (room.game.status === "waiting") {
      room.game.status = "playing";
    }
    room.game.updatedAt = room.updatedAt;
    return { role: "player", symbol: "O", room };
  }

  const existingSpectator = room.spectators.find(
    (spectator) => spectator.playerId === player.playerId
  );

  if (existingSpectator) {
    existingSpectator.nickname = player.nickname;
  } else {
    room.spectators.push(player);
  }

  return { role: "spectator", symbol: null, room };
}

export function restartGame(room) {
  const { X, O } = room.game.players;

  if (!X) {
    throw new GameError("Cannot restart without the first player.");
  }

  room.game = createGame({
    roomCode: room.roomCode,
    round: room.game.round + 1,
    xPlayer: X,
    oPlayer: O
  });
  room.updatedAt = room.game.updatedAt;

  return room.game;
}

export function getPlayerSymbol(game, playerId) {
  if (game.players.X?.playerId === playerId) {
    return "X";
  }

  if (game.players.O?.playerId === playerId) {
    return "O";
  }

  return null;
}

export function applyMove(game, playerId, index) {
  const cell = Number(index);
  const symbol = getPlayerSymbol(game, playerId);

  if (game.status !== "playing") {
    throw new GameError("Game is not active.");
  }

  if (!symbol) {
    throw new GameError("Only seated players can move.");
  }

  if (symbol !== game.currentTurn) {
    throw new GameError("It is not your turn.");
  }

  if (!Number.isInteger(cell) || cell < 0 || cell > 8) {
    throw new GameError("Move must target a board cell from 0 to 8.");
  }

  if (game.board[cell]) {
    throw new GameError("This cell is already occupied.");
  }

  const now = new Date().toISOString();
  game.board[cell] = symbol;
  game.moveHistory.push({
    moveNumber: game.moveHistory.length + 1,
    playerId,
    symbol,
    cell,
    at: now
  });

  const winner = detectWinner(game.board);
  if (winner) {
    finishGame(game, "win", winner, "line");
  } else if (isDraw(game.board)) {
    finishGame(game, "draw", null, "board-full");
  } else {
    game.currentTurn = symbol === "X" ? "O" : "X";
    game.updatedAt = now;
  }

  return game;
}

export function resignGame(game, playerId) {
  const symbol = getPlayerSymbol(game, playerId);

  if (!symbol) {
    throw new GameError("Only seated players can resign.");
  }

  if (game.status !== "playing") {
    throw new GameError("Only active games can be resigned.");
  }

  const winner = symbol === "X" ? "O" : "X";
  finishGame(game, "resign", winner, "resign");

  return game;
}

export function detectWinner(board) {
  for (const [a, b, c] of WIN_PATTERNS) {
    if (board[a] && board[a] === board[b] && board[a] === board[c]) {
      return board[a];
    }
  }

  return null;
}

export function isDraw(board) {
  return board.every(Boolean) && !detectWinner(board);
}

export function createCompletedMatch(game) {
  return {
    id: game.id,
    roomCode: game.roomCode,
    tournamentId: game.tournamentId || null,
    round: game.round,
    board: [...game.board],
    players: {
      X: game.players.X ? { ...game.players.X } : null,
      O: game.players.O ? { ...game.players.O } : null
    },
    winner: game.winner,
    result: game.result,
    moveHistory: game.moveHistory.map((move) => ({ ...move })),
    startedAt: game.createdAt,
    finishedAt: game.finishedAt
  };
}

export function updateLeaderboard(leaderboard, completedMatch) {
  const { X, O } = completedMatch.players;

  if (!X || !O) {
    return leaderboard;
  }

  ensureLeaderboardEntry(leaderboard, X);
  ensureLeaderboardEntry(leaderboard, O);

  if (completedMatch.result === "draw") {
    leaderboard[X.playerId].draws += 1;
    leaderboard[O.playerId].draws += 1;
  } else if (completedMatch.winner === "X") {
    leaderboard[X.playerId].wins += 1;
    leaderboard[O.playerId].losses += 1;
  } else if (completedMatch.winner === "O") {
    leaderboard[O.playerId].wins += 1;
    leaderboard[X.playerId].losses += 1;
  }

  leaderboard[X.playerId].totalGames += 1;
  leaderboard[O.playerId].totalGames += 1;

  return leaderboard;
}

export function sortedLeaderboard(leaderboard) {
  return Object.values(leaderboard)
    .map((entry) => ({
      ...entry,
      score: entry.wins * 3 + entry.draws
    }))
    .sort((a, b) => {
      if (b.score !== a.score) {
        return b.score - a.score;
      }

      if (b.wins !== a.wins) {
        return b.wins - a.wins;
      }

      return a.nickname.localeCompare(b.nickname);
    });
}

function finishGame(game, result, winner, reason) {
  const now = new Date().toISOString();
  game.status = "finished";
  game.result = result;
  game.winner = winner;
  game.finishReason = reason;
  game.finishedAt = now;
  game.updatedAt = now;
}

function toSeat(player, symbol) {
  return {
    playerId: player.playerId,
    nickname: player.nickname,
    symbol
  };
}

function ensureLeaderboardEntry(leaderboard, player) {
  if (!leaderboard[player.playerId]) {
    leaderboard[player.playerId] = {
      playerId: player.playerId,
      nickname: player.nickname,
      wins: 0,
      losses: 0,
      draws: 0,
      totalGames: 0
    };
  }

  leaderboard[player.playerId].nickname = player.nickname;
}
