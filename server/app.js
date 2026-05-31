import express from "express";
import cors from "cors";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { sortedLeaderboard } from "./game.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const clientDistPath = path.resolve(__dirname, "../dist/client");

export function createApp(store) {
  const app = express();

  app.use(cors());
  app.use(express.json());

  app.get("/api/health", (_req, res) => {
    res.json({
      ok: true,
      service: "lab2-tic-tac-toe",
      activeRooms: Object.keys(store.rooms).length,
      completedMatches: store.completedMatches.length
    });
  });

  app.get("/api/leaderboard", (_req, res) => {
    res.json({ leaderboard: sortedLeaderboard(store.leaderboard) });
  });

  app.get("/api/matches", (_req, res) => {
    res.json({
      active: Object.values(store.rooms).map((room) => ({
        id: room.game.id,
        roomCode: room.roomCode,
        status: room.game.status,
        players: room.game.players,
        createdAt: room.game.createdAt,
        updatedAt: room.game.updatedAt
      })),
      completed: [...store.completedMatches].reverse()
    });
  });

  app.get("/api/matches/:id", (req, res) => {
    const activeRoom = Object.values(store.rooms).find(
      (room) => room.game.id === req.params.id
    );

    if (activeRoom) {
      res.json({ match: activeRoom.game, active: true });
      return;
    }

    const completed = store.completedMatches.find(
      (match) => match.id === req.params.id
    );

    if (!completed) {
      res.status(404).json({ message: "Match not found." });
      return;
    }

    res.json({ match: completed, active: false });
  });

  if (existsSync(clientDistPath)) {
    app.use(express.static(clientDistPath));
    app.get(/^\/(?!api|socket\.io).*/, (_req, res) => {
      res.sendFile(path.join(clientDistPath, "index.html"));
    });
  }

  return app;
}
