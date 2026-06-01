import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createDefaultStore, sortedLeaderboard } from "./game.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DATA_DIR = path.join(__dirname, "data");
export const DB_PATH = path.join(DATA_DIR, "lab2.sqlite");

export function createDatabase(filePath = DB_PATH) {
  mkdirSync(path.dirname(filePath), { recursive: true });
  const db = new Database(filePath);

  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.pragma("busy_timeout = 5000");
  migrate(db);

  return db;
}

export function loadStoreFromDatabase(db) {
  const store = createDefaultStore();
  const players = loadPlayers(db);

  for (const row of db.prepare("SELECT * FROM rooms ORDER BY created_at").all()) {
    const gameRow = db
      .prepare("SELECT * FROM matches WHERE room_code = ? ORDER BY created_at DESC LIMIT 1")
      .get(row.code);

    if (!gameRow) {
      continue;
    }

    store.rooms[row.code] = {
      roomCode: row.code,
      spectators: parseJson(row.spectators_json, []),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      game: rowToGame(db, gameRow, players)
    };
  }

  const completedRows = db
    .prepare("SELECT * FROM matches WHERE status = 'finished' ORDER BY finished_at DESC LIMIT 100")
    .all();

  store.completedMatches = completedRows.map((row) =>
    gameToCompleted(rowToGame(db, row, players))
  );

  for (const row of db
    .prepare(
      `SELECT leaderboard.*, players.nickname
       FROM leaderboard
       LEFT JOIN players ON players.id = leaderboard.player_id`
    )
    .all()) {
    store.leaderboard[row.player_id] = {
      playerId: row.player_id,
      nickname: row.nickname || "Player",
      wins: row.wins,
      losses: row.losses,
      draws: row.draws,
      totalGames: row.total_games
    };
  }

  for (const row of db.prepare("SELECT * FROM tournaments ORDER BY created_at").all()) {
    const participants = db
      .prepare(
        `SELECT tournament_participants.*, players.nickname
         FROM tournament_participants
         LEFT JOIN players ON players.id = tournament_participants.player_id
         WHERE tournament_id = ?
         ORDER BY seed`
      )
      .all(row.id)
      .map((participant) => ({
        playerId: participant.player_id,
        nickname: participant.nickname || "Player",
        seed: participant.seed,
        status: participant.status
      }));

    store.tournaments[row.id] = {
      id: row.id,
      name: row.name,
      status: row.status,
      championPlayerId: row.champion_player_id,
      participants,
      rounds: parseJson(row.rounds_json, []),
      createdAt: row.created_at,
      startedAt: row.started_at,
      finishedAt: row.finished_at
    };
  }

  return store;
}

export function persistStore(db, store) {
  persistStoreTx(db)(store);
}

export function queryLeaderboard(db, limit = 20, offset = 0) {
  return db
    .prepare(
      `SELECT leaderboard.*, players.nickname,
              leaderboard.wins * 3 + leaderboard.draws AS score
       FROM leaderboard
       LEFT JOIN players ON players.id = leaderboard.player_id
       ORDER BY score DESC, wins DESC, players.nickname ASC
       LIMIT ? OFFSET ?`
    )
    .all(limit, offset)
    .map((row) => ({
      playerId: row.player_id,
      nickname: row.nickname || "Player",
      wins: row.wins,
      losses: row.losses,
      draws: row.draws,
      totalGames: row.total_games,
      score: row.score
    }));
}

export function queryMatches(db, { status = null, limit = 25, offset = 0 } = {}) {
  const players = loadPlayers(db);
  const rows = status
    ? db
        .prepare(
          "SELECT * FROM matches WHERE status = ? ORDER BY created_at DESC LIMIT ? OFFSET ?"
        )
        .all(status, limit, offset)
    : db.prepare("SELECT * FROM matches ORDER BY created_at DESC LIMIT ? OFFSET ?").all(limit, offset);

  return rows.map((row) => gameToCompleted(rowToGame(db, row, players)));
}

export function queryMatch(db, id) {
  const row = db.prepare("SELECT * FROM matches WHERE id = ?").get(id);
  if (!row) {
    return null;
  }

  return gameToCompleted(rowToGame(db, row, loadPlayers(db)));
}

export function queryTournament(db, id) {
  const store = loadStoreFromDatabase(db);
  return store.tournaments[id] || null;
}

function migrate(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS players (
      id TEXT PRIMARY KEY,
      nickname TEXT NOT NULL,
      created_at TEXT NOT NULL,
      last_seen_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS rooms (
      code TEXT PRIMARY KEY,
      status TEXT NOT NULL,
      spectators_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS matches (
      id TEXT PRIMARY KEY,
      room_code TEXT NOT NULL,
      tournament_id TEXT,
      round INTEGER NOT NULL,
      status TEXT NOT NULL,
      x_player_id TEXT,
      o_player_id TEXT,
      winner_symbol TEXT,
      result TEXT,
      board_json TEXT NOT NULL,
      current_turn TEXT NOT NULL,
      finish_reason TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      finished_at TEXT,
      FOREIGN KEY (x_player_id) REFERENCES players(id),
      FOREIGN KEY (o_player_id) REFERENCES players(id)
    );

    CREATE TABLE IF NOT EXISTS match_moves (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      match_id TEXT NOT NULL,
      move_number INTEGER NOT NULL,
      player_id TEXT NOT NULL,
      symbol TEXT NOT NULL,
      cell INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE(match_id, move_number),
      FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE CASCADE,
      FOREIGN KEY (player_id) REFERENCES players(id)
    );

    CREATE TABLE IF NOT EXISTS leaderboard (
      player_id TEXT PRIMARY KEY,
      wins INTEGER NOT NULL DEFAULT 0,
      losses INTEGER NOT NULL DEFAULT 0,
      draws INTEGER NOT NULL DEFAULT 0,
      total_games INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (player_id) REFERENCES players(id)
    );

    CREATE TABLE IF NOT EXISTS tournaments (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      status TEXT NOT NULL,
      champion_player_id TEXT,
      rounds_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL,
      started_at TEXT,
      finished_at TEXT,
      FOREIGN KEY (champion_player_id) REFERENCES players(id)
    );

    CREATE TABLE IF NOT EXISTS tournament_participants (
      tournament_id TEXT NOT NULL,
      player_id TEXT NOT NULL,
      seed INTEGER NOT NULL,
      status TEXT NOT NULL,
      PRIMARY KEY (tournament_id, player_id),
      FOREIGN KEY (tournament_id) REFERENCES tournaments(id) ON DELETE CASCADE,
      FOREIGN KEY (player_id) REFERENCES players(id)
    );

    CREATE INDEX IF NOT EXISTS idx_matches_status_created ON matches(status, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_matches_room ON matches(room_code);
    CREATE INDEX IF NOT EXISTS idx_matches_tournament ON matches(tournament_id, round);
    CREATE INDEX IF NOT EXISTS idx_moves_match ON match_moves(match_id, move_number);
    CREATE INDEX IF NOT EXISTS idx_tournaments_status ON tournaments(status, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_leaderboard_score ON leaderboard(wins DESC, draws DESC);
  `);
}

function persistStoreTx(db) {
  return db.transaction((store) => {
    for (const room of Object.values(store.rooms)) {
      persistRoom(db, room);
    }

    for (const match of store.completedMatches) {
      persistCompletedMatch(db, match);
    }

    for (const entry of Object.values(store.leaderboard)) {
      upsertPlayer(db, entry);
      db.prepare(
        `INSERT INTO leaderboard (player_id, wins, losses, draws, total_games)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(player_id) DO UPDATE SET
           wins = excluded.wins,
           losses = excluded.losses,
           draws = excluded.draws,
           total_games = excluded.total_games`
      ).run(entry.playerId, entry.wins, entry.losses, entry.draws, entry.totalGames);
    }

    for (const tournament of Object.values(store.tournaments || {})) {
      persistTournament(db, tournament);
    }
  });
}

function persistRoom(db, room) {
  for (const player of [
    room.game.players.X,
    room.game.players.O,
    ...room.spectators
  ].filter(Boolean)) {
    upsertPlayer(db, player);
  }

  db.prepare(
    `INSERT INTO rooms (code, status, spectators_json, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(code) DO UPDATE SET
       status = excluded.status,
       spectators_json = excluded.spectators_json,
       updated_at = excluded.updated_at`
  ).run(
    room.roomCode,
    room.game.status,
    JSON.stringify(room.spectators || []),
    room.createdAt,
    room.updatedAt
  );

  persistGame(db, room.game);
}

function persistCompletedMatch(db, match) {
  for (const player of [match.players.X, match.players.O].filter(Boolean)) {
    upsertPlayer(db, player);
  }

  persistGame(db, completedToGame(match));
}

function persistGame(db, game) {
  db.prepare(
    `INSERT INTO matches (
       id, room_code, tournament_id, round, status, x_player_id, o_player_id,
       winner_symbol, result, board_json, current_turn, finish_reason,
       created_at, updated_at, finished_at
     )
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       room_code = excluded.room_code,
       tournament_id = excluded.tournament_id,
       round = excluded.round,
       status = excluded.status,
       x_player_id = excluded.x_player_id,
       o_player_id = excluded.o_player_id,
       winner_symbol = excluded.winner_symbol,
       result = excluded.result,
       board_json = excluded.board_json,
       current_turn = excluded.current_turn,
       finish_reason = excluded.finish_reason,
       updated_at = excluded.updated_at,
       finished_at = excluded.finished_at`
  ).run(
    game.id,
    game.roomCode,
    game.tournamentId || null,
    game.round,
    game.status,
    game.players.X?.playerId || null,
    game.players.O?.playerId || null,
    game.winner,
    game.result,
    JSON.stringify(game.board),
    game.currentTurn,
    game.finishReason || null,
    game.createdAt,
    game.updatedAt,
    game.finishedAt
  );

  const moveStmt = db.prepare(
    `INSERT INTO match_moves (match_id, move_number, player_id, symbol, cell, created_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(match_id, move_number) DO UPDATE SET
       player_id = excluded.player_id,
       symbol = excluded.symbol,
       cell = excluded.cell,
       created_at = excluded.created_at`
  );

  for (const move of game.moveHistory || []) {
    moveStmt.run(game.id, move.moveNumber, move.playerId, move.symbol, move.cell, move.at);
  }
}

function persistTournament(db, tournament) {
  db.prepare(
    `INSERT INTO tournaments (
       id, name, status, champion_player_id, rounds_json, created_at, started_at, finished_at
     )
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       name = excluded.name,
       status = excluded.status,
       champion_player_id = excluded.champion_player_id,
       rounds_json = excluded.rounds_json,
       started_at = excluded.started_at,
       finished_at = excluded.finished_at`
  ).run(
    tournament.id,
    tournament.name,
    tournament.status,
    tournament.championPlayerId,
    JSON.stringify(tournament.rounds || []),
    tournament.createdAt,
    tournament.startedAt,
    tournament.finishedAt
  );

  const participantStmt = db.prepare(
    `INSERT INTO tournament_participants (tournament_id, player_id, seed, status)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(tournament_id, player_id) DO UPDATE SET
       seed = excluded.seed,
       status = excluded.status`
  );

  for (const participant of tournament.participants || []) {
    upsertPlayer(db, participant);
    participantStmt.run(
      tournament.id,
      participant.playerId,
      participant.seed,
      participant.status
    );
  }
}

function upsertPlayer(db, player) {
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO players (id, nickname, created_at, last_seen_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       nickname = excluded.nickname,
       last_seen_at = excluded.last_seen_at`
  ).run(player.playerId, player.nickname || "Player", now, now);
}

function rowToGame(db, row, players) {
  const moves = db
    .prepare("SELECT * FROM match_moves WHERE match_id = ? ORDER BY move_number")
    .all(row.id)
    .map((move) => ({
      moveNumber: move.move_number,
      playerId: move.player_id,
      symbol: move.symbol,
      cell: move.cell,
      at: move.created_at
    }));

  return {
    id: row.id,
    roomCode: row.room_code,
    tournamentId: row.tournament_id,
    round: row.round,
    board: parseJson(row.board_json, Array(9).fill(null)),
    players: {
      X: row.x_player_id ? seat(players[row.x_player_id], "X") : null,
      O: row.o_player_id ? seat(players[row.o_player_id], "O") : null
    },
    status: row.status,
    currentTurn: row.current_turn,
    winner: row.winner_symbol,
    result: row.result,
    finishReason: row.finish_reason,
    moveHistory: moves,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    finishedAt: row.finished_at
  };
}

function completedToGame(match) {
  return {
    id: match.id,
    roomCode: match.roomCode,
    tournamentId: match.tournamentId || null,
    round: match.round,
    board: match.board,
    players: match.players,
    status: "finished",
    currentTurn: "X",
    winner: match.winner,
    result: match.result,
    moveHistory: match.moveHistory || [],
    createdAt: match.startedAt,
    updatedAt: match.finishedAt || match.startedAt,
    finishedAt: match.finishedAt
  };
}

function gameToCompleted(game) {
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

function loadPlayers(db) {
  return Object.fromEntries(
    db
      .prepare("SELECT id, nickname FROM players")
      .all()
      .map((row) => [row.id, { playerId: row.id, nickname: row.nickname }])
  );
}

function seat(player, symbol) {
  if (!player) {
    return null;
  }

  return {
    playerId: player.playerId,
    nickname: player.nickname,
    symbol
  };
}

function parseJson(value, fallback) {
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}
