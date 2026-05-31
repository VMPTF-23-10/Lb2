import { Server } from "socket.io";
import {
  GameError,
  applyMove,
  attachPlayerToRoom,
  createCompletedMatch,
  createPlayer,
  createRoom,
  resignGame,
  restartGame,
  sortedLeaderboard,
  updateLeaderboard
} from "./game.js";

const ROOM_PREFIX = "room:";

export function attachRealtime(httpServer, store, saveStore) {
  const io = new Server(httpServer, {
    cors: {
      origin: "*"
    }
  });

  io.on("connection", (socket) => {
    socket.on("player:join", (payload = {}, reply) => {
      try {
        const player = createPlayer(payload.playerId, payload.nickname);
        socket.data.player = player;
        reply?.({ ok: true, player });
        emitLobby(io, store);
      } catch (error) {
        fail(socket, reply, error);
      }
    });

    socket.on("room:create", async (_payload = {}, reply) => {
      try {
        const player = requirePlayer(socket);
        const roomCode = createRoomCode(store.rooms);
        const room = createRoom(roomCode, player);

        store.rooms[roomCode] = room;
        socket.join(roomChannel(roomCode));

        await saveStore(store);
        emitRoom(io, room);
        emitLobby(io, store);
        reply?.({ ok: true, room: publicRoom(room), role: "player", symbol: "X" });
      } catch (error) {
        fail(socket, reply, error);
      }
    });

    socket.on("room:join", async (payload = {}, reply) => {
      try {
        const player = requirePlayer(socket);
        const roomCode = normalizeRoomCode(payload.roomCode);
        const room = store.rooms[roomCode];

        if (!room) {
          throw new GameError("Room not found.");
        }

        const result = attachPlayerToRoom(room, player);
        socket.join(roomChannel(roomCode));

        await saveStore(store);
        emitRoom(io, room);
        emitLobby(io, store);
        reply?.({ ok: true, room: publicRoom(room), ...result });
      } catch (error) {
        fail(socket, reply, error);
      }
    });

    socket.on("game:move", async (payload = {}, reply) => {
      try {
        const player = requirePlayer(socket);
        const room = requireRoom(store, payload.roomCode);
        const wasPlaying = room.game.status === "playing";

        applyMove(room.game, player.playerId, payload.index);
        room.updatedAt = room.game.updatedAt;

        if (wasPlaying && room.game.status === "finished") {
          completeMatch(store, room.game);
        }

        await saveStore(store);
        emitRoom(io, room);
        emitLeaderboard(io, store);
        emitMatchHistory(io, store);
        emitLobby(io, store);
        reply?.({ ok: true, room: publicRoom(room) });
      } catch (error) {
        fail(socket, reply, error);
      }
    });

    socket.on("game:restart", async (payload = {}, reply) => {
      try {
        const player = requirePlayer(socket);
        const room = requireRoom(store, payload.roomCode);

        if (!room.game.players.X || !room.game.players.O) {
          throw new GameError("Two players are required to restart.");
        }

        if (!["X", "O"].some((symbol) => room.game.players[symbol]?.playerId === player.playerId)) {
          throw new GameError("Only seated players can restart the game.");
        }

        restartGame(room);

        await saveStore(store);
        emitRoom(io, room);
        emitLobby(io, store);
        reply?.({ ok: true, room: publicRoom(room) });
      } catch (error) {
        fail(socket, reply, error);
      }
    });

    socket.on("game:resign", async (payload = {}, reply) => {
      try {
        const player = requirePlayer(socket);
        const room = requireRoom(store, payload.roomCode);
        const wasPlaying = room.game.status === "playing";

        resignGame(room.game, player.playerId);
        room.updatedAt = room.game.updatedAt;

        if (wasPlaying && room.game.status === "finished") {
          completeMatch(store, room.game);
        }

        await saveStore(store);
        emitRoom(io, room);
        emitLeaderboard(io, store);
        emitMatchHistory(io, store);
        emitLobby(io, store);
        reply?.({ ok: true, room: publicRoom(room) });
      } catch (error) {
        fail(socket, reply, error);
      }
    });
  });

  return io;
}

export function publicRoom(room) {
  return {
    roomCode: room.roomCode,
    spectators: room.spectators,
    createdAt: room.createdAt,
    updatedAt: room.updatedAt,
    game: room.game
  };
}

function completeMatch(store, game) {
  if (store.completedMatches.some((match) => match.id === game.id)) {
    return;
  }

  const completed = createCompletedMatch(game);
  store.completedMatches.push(completed);
  updateLeaderboard(store.leaderboard, completed);
}

function emitRoom(io, room) {
  io.to(roomChannel(room.roomCode)).emit("game:update", publicRoom(room));
}

function emitLobby(io, store) {
  io.emit(
    "lobby:update",
    Object.values(store.rooms).map((room) => ({
      id: room.game.id,
      roomCode: room.roomCode,
      status: room.game.status,
      players: room.game.players,
      spectatorsCount: room.spectators.length,
      updatedAt: room.updatedAt
    }))
  );
}

function emitLeaderboard(io, store) {
  io.emit("leaderboard:update", sortedLeaderboard(store.leaderboard));
}

function emitMatchHistory(io, store) {
  io.emit("match:history", [...store.completedMatches].reverse());
}

function fail(socket, reply, error) {
  const message = error instanceof Error ? error.message : "Unexpected error.";
  const payload = { ok: false, message };

  socket.emit("error", payload);
  reply?.(payload);
}

function requirePlayer(socket) {
  if (!socket.data.player) {
    throw new GameError("Join with a nickname first.");
  }

  return socket.data.player;
}

function requireRoom(store, roomCodeValue) {
  const roomCode = normalizeRoomCode(roomCodeValue);
  const room = store.rooms[roomCode];

  if (!room) {
    throw new GameError("Room not found.");
  }

  return room;
}

function normalizeRoomCode(value) {
  return String(value || "").trim().toUpperCase();
}

export function createRoomCode(rooms) {
  let code = "";
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

  do {
    code = Array.from({ length: 5 }, () =>
      alphabet[Math.floor(Math.random() * alphabet.length)]
    ).join("");
  } while (rooms[code]);

  return code;
}

function roomChannel(roomCode) {
  return `${ROOM_PREFIX}${roomCode}`;
}
