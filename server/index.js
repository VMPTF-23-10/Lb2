import { createServer } from "node:http";
import { createApp } from "./app.js";
import { attachRealtime } from "./realtime.js";
import { loadStore, saveStore } from "./storage.js";

const PORT = Number(process.env.PORT || 3001);
const store = await loadStore();
const app = createApp(store);
const httpServer = createServer(app);

attachRealtime(httpServer, store, saveStore);

httpServer.listen(PORT, () => {
  console.log(`Server listening on http://127.0.0.1:${PORT}`);
});
