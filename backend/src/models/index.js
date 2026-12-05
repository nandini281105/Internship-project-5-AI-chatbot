import mongoose from "mongoose";
import { randomUUID } from "crypto";

const preferencesSchema = new mongoose.Schema(
  {
    chatbotName: { type: String, default: "Harbor" },
    theme: { type: String, enum: ["light", "dark"], default: "dark" },
    category: { type: String, default: "casual" },
    model: { type: String, default: "gpt-4o-mini" },
    apiProvider: { type: String, enum: ["auto", "openai", "gemini", "anthropic", "groq", "custom"], default: "auto" },
    apiKey: { type: String, default: "" },
    apiBaseUrl: { type: String, default: "" },
  },
  { _id: false }
);

const userSchema = new mongoose.Schema(
  {
    _id: { type: String, default: () => randomUUID() },
    name: { type: String, required: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true },
    role: { type: String, enum: ["user", "admin"], default: "user" },
    preferences: { type: preferencesSchema, default: () => ({}) },
  },
  { timestamps: true }
);

const conversationSchema = new mongoose.Schema(
  {
    _id: { type: String, default: () => randomUUID() },
    userId: { type: String, required: true, index: true },
    title: { type: String, default: "New chat" },
    category: { type: String, default: "casual" },
    model: { type: String, default: "gpt-4o-mini" },
  },
  { timestamps: true }
);

conversationSchema.index({ userId: 1, updatedAt: -1 });

const messageSchema = new mongoose.Schema(
  {
    _id: { type: String, default: () => randomUUID() },
    conversationId: { type: String, required: true, index: true },
    userId: { type: String, required: true, index: true },
    role: { type: String, enum: ["user", "assistant"], required: true },
    content: { type: String, required: true },
    model: { type: String, default: null },
    rating: { type: Number, default: null },
    comment: { type: String, default: "" },
    demo: { type: Boolean, default: false },
    latencyMs: { type: Number, default: null },
  },
  { timestamps: true }
);

messageSchema.index({ conversationId: 1, createdAt: 1 });
messageSchema.index({ createdAt: -1 });

export function buildModels() {
  return {
    User: mongoose.models.User || mongoose.model("User", userSchema),
    Conversation: mongoose.models.Conversation || mongoose.model("Conversation", conversationSchema),
    Message: mongoose.models.Message || mongoose.model("Message", messageSchema),
  };
}
