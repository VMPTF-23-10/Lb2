import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createDefaultStore } from "./game.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const STORE_PATH = path.join(__dirname, "data", "store.json");

export async function loadStore() {
  try {
    const raw = await readFile(STORE_PATH, "utf8");
    return normalizeStore(JSON.parse(raw));
  } catch (error) {
    if (error.code !== "ENOENT") {
      console.warn(`Cannot load store: ${error.message}`);
    }

    return createDefaultStore();
  }
}

export async function saveStore(store) {
  await mkdir(path.dirname(STORE_PATH), { recursive: true });
  await writeFile(STORE_PATH, JSON.stringify(normalizeStore(store), null, 2));
}

function normalizeStore(value) {
  const defaults = createDefaultStore();
  return {
    rooms: value?.rooms || defaults.rooms,
    completedMatches: value?.completedMatches || defaults.completedMatches,
    leaderboard: value?.leaderboard || defaults.leaderboard
  };
}
