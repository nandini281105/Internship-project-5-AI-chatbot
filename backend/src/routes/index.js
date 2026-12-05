import { Router } from "express";
import rateLimit from "express-rate-limit";
import { requireAdmin, requireAuth } from "../middleware/auth.js";
import { asyncRoute } from "../middleware/error.js";
import * as auth from "../controllers/authController.js";
import * as chat from "../controllers/chatController.js";
import * as admin from "../controllers/adminController.js";
import { hasLiveProvider } from "../config/index.js";
import { dbMode } from "../services/store.js";

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many attempts. Wait a few minutes and try again." },
});

const messageLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many messages. Wait a minute and try again." },
});

export const api = Router();

api.get("/health", (req, res) => {
  res.json({ ok: true, db: dbMode(), live: hasLiveProvider() });
});

api.get("/models", auth.catalog);
api.post("/auth/register", authLimiter, asyncRoute(auth.register));
api.post("/auth/login", authLimiter, asyncRoute(auth.login));
api.get("/auth/me", requireAuth, asyncRoute(auth.me));
api.patch("/auth/preferences", requireAuth, asyncRoute(auth.updatePreferences));

api.get("/conversations", requireAuth, asyncRoute(chat.listConversations));
api.post("/conversations", requireAuth, asyncRoute(chat.createConversation));
api.get("/conversations/:id", requireAuth, asyncRoute(chat.getConversation));
api.patch("/conversations/:id", requireAuth, asyncRoute(chat.renameConversation));
api.delete("/conversations/:id", requireAuth, asyncRoute(chat.removeConversation));
api.post("/conversations/:id/messages", requireAuth, messageLimiter, asyncRoute(chat.sendMessage));
api.post("/conversations/:id/retry", requireAuth, messageLimiter, asyncRoute(chat.retryMessage));

api.post("/messages/:id/rating", requireAuth, asyncRoute(chat.rateMessage));
api.get("/admin/stats", requireAuth, requireAdmin, asyncRoute(admin.stats));
