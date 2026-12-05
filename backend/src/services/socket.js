import jwt from "jsonwebtoken";
import { config } from "../config/index.js";
import { store } from "./store.js";

export function attachSocket(io) {
  io.use((socket, next) => {
    try {
      const token = socket.handshake.auth?.token;
      socket.user = jwt.verify(token, config.jwtSecret);
      return next();
    } catch {
      return next(new Error("unauthorized"));
    }
  });

  io.on("connection", (socket) => {
    socket.join(`user:${socket.user.sub}`);

    socket.on("join", async ({ conversationId } = {}, ack) => {
      const reply = (payload) => {
        if (typeof ack === "function") ack(payload);
      };
      if (typeof conversationId !== "string" || !conversationId) {
        reply({ ok: false });
        return;
      }
      const conversation = await store.getConversation(conversationId, socket.user.sub);
      if (!conversation) {
        socket.emit("chat:error", { error: "Conversation not found." });
        reply({ ok: false });
        return;
      }
      socket.join(`conv:${conversationId}`);
      reply({ ok: true });
    });
  });
}

export function emitChat(io, conversationId, payload, userId = null) {
  if (!io) return;
  const target = userId ? io.to(`conv:${conversationId}`).to(`user:${userId}`) : io.to(`conv:${conversationId}`);
  target.emit("chat:event", payload);
}

export function emitUser(io, userId, payload) {
  if (!io || !userId) return;
  io.to(`user:${userId}`).emit("chat:event", payload);
}
