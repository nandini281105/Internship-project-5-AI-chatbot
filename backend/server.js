import http from "http";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import { Server } from "socket.io";
import { config } from "./src/config/index.js";
import { initDb } from "./src/services/store.js";
import { attachSocket } from "./src/services/socket.js";
import { api } from "./src/routes/index.js";
import { errorHandler } from "./src/middleware/error.js";

await initDb();

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: config.clientOrigin, credentials: true },
});

app.set("trust proxy", 1);
app.set("io", io);
app.use(helmet({
  contentSecurityPolicy: false,
  crossOriginEmbedderPolicy: false,
  crossOriginResourcePolicy: { policy: "cross-origin" },
}));
app.use(cors({ origin: config.clientOrigin, credentials: true }));
app.use(express.json({ limit: "1mb" }));
app.use("/api", api);
app.use((req, res) => res.status(404).json({ error: "Not found." }));
app.use(errorHandler);

attachSocket(io);

server.listen(config.port, () => {
  console.log(`Harbor API listening on http://localhost:${config.port}`);
});
