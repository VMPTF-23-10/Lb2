import React, { useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { io } from "socket.io-client";
import "./styles.css";

const PLAYER_ID_KEY = "lab2.playerId";
const NICKNAME_KEY = "lab2.nickname";
const socket = io({ autoConnect: true });

function App() {
  const [playerId] = useState(getOrCreatePlayerId);
  const playerIdRef = useRef(playerId);
  const [nickname, setNickname] = useState(
    () => localStorage.getItem(NICKNAME_KEY) || ""
  );
  const [joined, setJoined] = useState(false);
  const [roomCodeInput, setRoomCodeInput] = useState("");
  const [room, setRoom] = useState(null);
  const [lobby, setLobby] = useState([]);
  const [leaderboard, setLeaderboard] = useState([]);
  const [matches, setMatches] = useState([]);
  const [notice, setNotice] = useState("");

  const game = room?.game;
  const mySymbol = useMemo(
    () => getMySymbol(game, playerId),
    [game, playerId]
  );

  useEffect(() => {
    playerIdRef.current = playerId;
  }, [playerId]);

  useEffect(() => {
    fetchInitialData();
    autoJoinSavedPlayer();

    socket.on("connect", autoJoinSavedPlayer);
    socket.on("game:update", (nextRoom) => {
      setRoom((current) => {
        if (!current || current.roomCode === nextRoom.roomCode) {
          return nextRoom;
        }

        return current;
      });
    });
    socket.on("lobby:update", setLobby);
    socket.on("leaderboard:update", setLeaderboard);
    socket.on("match:history", setMatches);
    socket.on("error", (payload) => showNotice(payload.message));

    return () => {
      socket.off("connect", autoJoinSavedPlayer);
      socket.off("game:update");
      socket.off("lobby:update");
      socket.off("leaderboard:update");
      socket.off("match:history");
      socket.off("error");
    };
  }, []);

  async function fetchInitialData() {
    const [leaderboardResponse, matchesResponse] = await Promise.all([
      fetch("/api/leaderboard"),
      fetch("/api/matches")
    ]);
    const leaderboardPayload = await leaderboardResponse.json();
    const matchesPayload = await matchesResponse.json();

    setLeaderboard(leaderboardPayload.leaderboard || []);
    setMatches(matchesPayload.completed || []);
    setLobby(matchesPayload.active || []);
  }

  function joinPlayer(event) {
    event.preventDefault();
    const safeNickname = nickname.trim();

    if (!safeNickname) {
      showNotice("Enter nickname.");
      return;
    }

    joinSocketPlayer(safeNickname, true);
  }

  function autoJoinSavedPlayer() {
    const savedNickname = (localStorage.getItem(NICKNAME_KEY) || "").trim();

    if (savedNickname) {
      setNickname(savedNickname);
      joinSocketPlayer(savedNickname, false);
    }
  }

  function joinSocketPlayer(safeNickname, notify) {
    socket.emit(
      "player:join",
      { playerId: playerIdRef.current, nickname: safeNickname },
      (reply) => {
        if (!reply.ok) {
          showNotice(reply.message);
          return;
        }

        localStorage.setItem(NICKNAME_KEY, safeNickname);
        setJoined(true);
        if (notify) {
          showNotice(`Joined as ${safeNickname}.`);
        }
      }
    );
  }

  function createRoom() {
    socket.emit("room:create", {}, (reply) => {
      if (!reply.ok) {
        showNotice(reply.message);
        return;
      }

      setRoom(reply.room);
      setRoomCodeInput(reply.room.roomCode);
      showNotice(`Room ${reply.room.roomCode} created.`);
    });
  }

  function joinRoom(event) {
    event?.preventDefault();
    joinRoomByCode(roomCodeInput.trim().toUpperCase());
  }

  function joinRoomByCode(roomCode) {
    if (!roomCode) {
      showNotice("Enter room code.");
      return;
    }

    socket.emit("room:join", { roomCode }, (reply) => {
      if (!reply.ok) {
        showNotice(reply.message);
        return;
      }

      setRoom(reply.room);
      showNotice(
        reply.role === "spectator"
          ? `You are spectating room ${roomCode}.`
          : `You play as ${reply.symbol}.`
      );
    });
  }

  function makeMove(index) {
    if (!room) {
      return;
    }

    socket.emit("game:move", { roomCode: room.roomCode, index }, (reply) => {
      if (!reply.ok) {
        showNotice(reply.message);
      }
    });
  }

  function restartGame() {
    socket.emit("game:restart", { roomCode: room.roomCode }, (reply) => {
      if (!reply.ok) {
        showNotice(reply.message);
      }
    });
  }

  function resign() {
    socket.emit("game:resign", { roomCode: room.roomCode }, (reply) => {
      if (!reply.ok) {
        showNotice(reply.message);
      }
    });
  }

  function showNotice(message) {
    setNotice(message);
    window.clearTimeout(showNotice.timer);
    showNotice.timer = window.setTimeout(() => setNotice(""), 3200);
  }

  return (
    <main className="app-shell">
      <header className="topbar">
        <div>
          <p className="eyebrow">Lab 2 · Variant 7 · Levels 1-3</p>
          <h1>Tic-Tac-Toe Online</h1>
        </div>
        <span className={socket.connected ? "status ok" : "status"}>
          {socket.connected ? "online" : "offline"}
        </span>
      </header>

      {notice ? <div className="notice">{notice}</div> : null}

      <section className="workspace">
        <aside className="sidebar">
          <section className="panel">
            <div className="panel-heading">
              <h2>Profile</h2>
              <span className={joined ? "badge ok" : "badge"}>
                {joined ? "joined" : "local"}
              </span>
            </div>
            <form className="stack" onSubmit={joinPlayer}>
              <label>
                Nickname
                <input
                  value={nickname}
                  onChange={(event) => setNickname(event.target.value)}
                  placeholder="student7"
                  maxLength={24}
                />
              </label>
              <button type="submit">{joined ? "Update" : "Join"}</button>
            </form>
            <p className="tiny">ID: {playerId.slice(0, 8)}</p>
          </section>

          <section className="panel">
            <div className="panel-heading">
              <h2>Room</h2>
            </div>
            <div className="stack">
              <button type="button" onClick={createRoom} disabled={!joined}>
                Create room
              </button>
              <form className="join-form" onSubmit={joinRoom}>
                <input
                  value={roomCodeInput}
                  onChange={(event) => setRoomCodeInput(event.target.value.toUpperCase())}
                  placeholder="Code"
                  maxLength={5}
                />
                <button type="submit" disabled={!joined || !roomCodeInput.trim()}>
                  Join
                </button>
              </form>
            </div>
          </section>

          <Lobby lobby={lobby} selectedRoomCode={room?.roomCode} onJoin={joinRoomByCode} />
        </aside>

        <section className="main-column">
          <GamePanel
            room={room}
            mySymbol={mySymbol}
            playerId={playerId}
            onMove={makeMove}
            onRestart={restartGame}
            onResign={resign}
          />
        </section>

        <aside className="sidebar">
          <Leaderboard entries={leaderboard} />
          <RecentMatches matches={matches} />
        </aside>
      </section>
    </main>
  );
}

function Lobby({ lobby, selectedRoomCode, onJoin }) {
  return (
    <section className="panel">
      <div className="panel-heading">
        <h2>Lobby</h2>
        <span className="badge">{lobby.length}</span>
      </div>
      {lobby.length === 0 ? (
        <EmptyState title="No rooms yet" />
      ) : (
        <div className="list">
          {lobby.map((entry) => (
            <button
              type="button"
              className={`list-row ${selectedRoomCode === entry.roomCode ? "selected" : ""}`}
              key={entry.roomCode}
              onClick={() => onJoin(entry.roomCode)}
            >
              <span>
                <strong>{entry.roomCode}</strong>
                <small>{formatPlayers(entry.players)}</small>
              </span>
              <em>{entry.status}</em>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

function GamePanel({ room, mySymbol, playerId, onMove, onRestart, onResign }) {
  if (!room) {
    return <EmptyState title="Create or join a room to start" large />;
  }

  const { game } = room;
  const canMove = game.status === "playing" && mySymbol === game.currentTurn;

  return (
    <section className="game-panel">
      <header className="game-header">
        <div>
          <p className="eyebrow">Room</p>
          <h2>{room.roomCode}</h2>
        </div>
        <span className={canMove ? "status ok" : "status"}>
          {gameStatus(game, mySymbol)}
        </span>
      </header>

      <div className="score-strip">
        <PlayerSeat seat={game.players.X} active={game.currentTurn === "X"} mine={mySymbol === "X"} />
        <div className="turn-chip">{mySymbol ? `Your symbol: ${mySymbol}` : "Spectator"}</div>
        <PlayerSeat seat={game.players.O} active={game.currentTurn === "O"} mine={mySymbol === "O"} />
      </div>

      <div className="board">
        {game.board.map((cell, index) => (
          <button
            key={index}
            type="button"
            className={`cell ${cell ? `cell-${cell.toLowerCase()}` : ""}`}
            disabled={!canMove || Boolean(cell)}
            onClick={() => onMove(index)}
          >
            {cell}
          </button>
        ))}
      </div>

      <div className="actions">
        <button type="button" onClick={onRestart} disabled={!mySymbol}>
          Restart
        </button>
        <button
          type="button"
          className="secondary"
          onClick={onResign}
          disabled={!mySymbol || game.status !== "playing"}
        >
          Resign
        </button>
      </div>

      <MoveList moves={game.moveHistory} playerId={playerId} />
    </section>
  );
}

function PlayerSeat({ seat, active, mine }) {
  return (
    <div className={`seat ${active ? "active" : ""} ${mine ? "mine" : ""}`}>
      <span className="seat-symbol">{seat?.symbol || "?"}</span>
      <span>{seat?.nickname || "Waiting"}</span>
    </div>
  );
}

function MoveList({ moves, playerId }) {
  return (
    <section className="panel flat">
      <h2>Moves</h2>
      {moves.length === 0 ? (
        <p className="muted">No moves yet.</p>
      ) : (
        <ol>
          {moves.map((move) => (
            <li key={move.moveNumber}>
              {move.symbol} to cell {move.cell + 1}
              {move.playerId === playerId ? <strong> you</strong> : null}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function Leaderboard({ entries }) {
  return (
    <section className="panel">
      <div className="panel-heading">
        <h2>Leaderboard</h2>
      </div>
      {entries.length === 0 ? (
        <EmptyState title="No scores yet" />
      ) : (
        <div className="list">
          {entries.map((entry, index) => (
            <div className="table-row" key={entry.playerId}>
              <span>{index + 1}</span>
              <strong>{entry.nickname}</strong>
              <span>{entry.score}</span>
              <small>{entry.wins}/{entry.draws}/{entry.losses}</small>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function RecentMatches({ matches }) {
  return (
    <section className="panel">
      <div className="panel-heading">
        <h2>History</h2>
      </div>
      {matches.length === 0 ? (
        <EmptyState title="No completed matches" />
      ) : (
        <div className="list">
          {matches.slice(0, 8).map((match) => (
            <article className="match-row" key={match.id}>
              <div>
                <strong>{match.roomCode}</strong>
                <span>
                  {match.players.X?.nickname || "X"} vs {match.players.O?.nickname || "O"}
                </span>
              </div>
              <small>{formatResult(match)}</small>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

function EmptyState({ title, large = false }) {
  return <div className={`empty-state ${large ? "large" : ""}`}>{title}</div>;
}

function gameStatus(game, mySymbol) {
  if (game.status === "waiting") {
    return "Waiting for opponent";
  }

  if (game.status === "finished") {
    if (game.result === "draw") {
      return "Draw";
    }

    return `${game.players[game.winner]?.nickname || game.winner} won`;
  }

  if (!mySymbol) {
    return `Turn: ${game.currentTurn}`;
  }

  return mySymbol === game.currentTurn ? "Your turn" : `Turn: ${game.currentTurn}`;
}

function formatPlayers(players) {
  const x = players.X?.nickname || "X";
  const o = players.O?.nickname || "waiting";
  return `${x} vs ${o}`;
}

function formatResult(match) {
  if (match.result === "draw") {
    return "draw";
  }

  const winner = match.players[match.winner]?.nickname || match.winner;
  return `${winner} won`;
}

function getMySymbol(game, playerId) {
  if (!game) {
    return null;
  }

  if (game.players.X?.playerId === playerId) {
    return "X";
  }

  if (game.players.O?.playerId === playerId) {
    return "O";
  }

  return null;
}

function getOrCreatePlayerId() {
  const existing = localStorage.getItem(PLAYER_ID_KEY);

  if (existing) {
    return existing;
  }

  const next = generatePlayerId();
  localStorage.setItem(PLAYER_ID_KEY, next);
  return next;
}

function generatePlayerId() {
  return (
    globalThis.crypto?.randomUUID?.() ||
    `player_${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}`
  );
}

createRoot(document.getElementById("root")).render(<App />);
