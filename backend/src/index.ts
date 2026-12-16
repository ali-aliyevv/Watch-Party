import { createServer } from "node:http";
import cors from "cors";
import express from "express";
import { Server } from "socket.io";
import { config } from "./config.js";
import { registerHttp } from "./http.js";
import { registerSockets } from "./sockets.js";
import * as store from "./store.js";

await store.load();

const app = express();
app.set("trust proxy", "loopback");
app.disable("x-powered-by");
app.use((_req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  next();
});
app.use(cors({ origin: config.clientOrigins }));
app.use(express.json({ limit: "64kb" }));
registerHttp(app);

const httpServer = createServer(app);
const io = new Server(httpServer, {
  cors: { origin: config.clientOrigins },
  maxHttpBufferSize: 2_000_000, // subtitles files travel over the socket
  pingInterval: 20_000,
  pingTimeout: 20_000,
});
registerSockets(io);

setInterval(() => void store.save(), 5_000);
setInterval(() => store.sweep(), 10 * 60_000);

function shutdown() {
  store.saveSync();
  process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

httpServer.listen(config.port, () => console.log(`WatchParty backend: http://localhost:${config.port}`));
