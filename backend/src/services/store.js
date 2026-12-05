import fs from "fs";
import os from "os";
import path from "path";
import { randomUUID } from "crypto";
import mongoose from "mongoose";
import { config } from "../config/index.js";
import { buildModels } from "../models/index.js";

const memory = { users: [], conversations: [], messages: [] };
let mode = "file";
let models = null;
let writing = Promise.resolve();
const filePath = path.join(os.homedir(), ".harbor-chatbot", "store.json");

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function serialize(doc, { keepSecret = false } = {}) {
  if (!doc) return null;
  const raw = typeof doc.toObject === "function" ? doc.toObject() : clone(doc);
  const row = { ...raw, id: raw._id };
  delete row.__v;
  if (!keepSecret) {
    delete row.passwordHash;
    if (row.preferences) {
      const hasApiKey = Boolean(row.preferences.apiKey);
      delete row.preferences.apiKey;
      row.preferences = {
        apiProvider: "auto",
        apiBaseUrl: "",
        ...row.preferences,
        hasApiKey,
      };
    }
  }
  for (const key of ["createdAt", "updatedAt"]) {
    if (row[key]) row[key] = new Date(row[key]).toISOString();
  }
  return row;
}

function loadFile() {
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
    memory.users = parsed.users || [];
    memory.conversations = parsed.conversations || [];
    memory.messages = parsed.messages || [];
  } catch {
    memory.users = [];
    memory.conversations = [];
    memory.messages = [];
  }
}

function persist() {
  writing = writing.then(async () => {
    await fs.promises.mkdir(path.dirname(filePath), { recursive: true });
    const tmp = `${filePath}.tmp`;
    await fs.promises.writeFile(tmp, JSON.stringify(memory));
    await fs.promises.copyFile(tmp, filePath);
    await fs.promises.unlink(tmp).catch(() => {});
  });
  return writing;
}

function byUpdatedDesc(a, b) {
  return new Date(b.updatedAt) - new Date(a.updatedAt);
}

export async function initDb() {
  if (config.mongoUri) {
    try {
      await mongoose.connect(config.mongoUri, { serverSelectionTimeoutMS: 4000 });
      models = buildModels();
      mode = "mongo";
      console.log("Connected to MongoDB");
      return;
    } catch (error) {
      console.warn(`MongoDB unavailable (${error.message}). Using the local file store.`);
    }
  } else {
    console.log("MONGODB_URI is empty. Using the local file store.");
  }
  loadFile();
  mode = "file";
  console.log(`File store: ${filePath}`);
}

export function dbMode() {
  return mode;
}

export const store = {
  async createUser({ name, email, passwordHash, role }) {
    const now = new Date().toISOString();
    const doc = {
      _id: randomUUID(),
      name,
      email,
      passwordHash,
      role,
      preferences: {
        chatbotName: "Harbor",
        theme: "dark",
        category: "casual",
        model: "gpt-4o-mini",
        apiProvider: "auto",
        apiKey: "",
        apiBaseUrl: "",
      },
      createdAt: now,
      updatedAt: now,
    };
    if (mode === "mongo") {
      const created = await models.User.create(doc);
      return serialize(created);
    }
    memory.users.push(doc);
    await persist();
    return serialize(doc);
  },

  async findUserByEmail(email) {
    if (mode === "mongo") {
      const user = await models.User.findOne({ email }).lean();
      return serialize(user, { keepSecret: true });
    }
    return serialize(
      memory.users.find((user) => user.email === email),
      { keepSecret: true }
    );
  },

  async findUserById(id) {
    if (mode === "mongo") {
      const user = await models.User.findById(id).lean();
      return serialize(user);
    }
    return serialize(memory.users.find((user) => user._id === id));
  },

  async findUserWithSecretsById(id) {
    if (mode === "mongo") {
      const user = await models.User.findById(id).lean();
      return serialize(user, { keepSecret: true });
    }
    return serialize(memory.users.find((user) => user._id === id), { keepSecret: true });
  },

  async updatePreferences(id, patch) {
    const cleanPatch = { ...patch };
    if (cleanPatch.clearApiKey) {
      cleanPatch.apiKey = "";
    }
    delete cleanPatch.clearApiKey;

    if (mode === "mongo") {
      const user = await models.User.findById(id);
      if (!user) return null;
      user.preferences = { ...user.preferences.toObject(), ...cleanPatch };
      await user.save();
      return serialize(user);
    }
    const user = memory.users.find((row) => row._id === id);
    if (!user) return null;
    user.preferences = { ...user.preferences, ...cleanPatch };
    user.updatedAt = new Date().toISOString();
    await persist();
    return serialize(user);
  },

  async listConversations(userId) {
    if (mode === "mongo") {
      const rows = await models.Conversation.find({ userId }).sort({ updatedAt: -1 }).lean();
      return rows.map((row) => serialize(row));
    }
    return memory.conversations
      .filter((row) => row.userId === userId)
      .sort(byUpdatedDesc)
      .map((row) => serialize(row));
  },

  async createConversation({ userId, category, model }) {
    const now = new Date().toISOString();
    const doc = {
      _id: randomUUID(),
      userId,
      title: "New chat",
      category,
      model,
      createdAt: now,
      updatedAt: now,
    };
    if (mode === "mongo") {
      const created = await models.Conversation.create(doc);
      return serialize(created);
    }
    memory.conversations.push(doc);
    await persist();
    return serialize(doc);
  },

  async getConversation(id, userId) {
    if (mode === "mongo") {
      const row = await models.Conversation.findOne({ _id: id, userId }).lean();
      return serialize(row);
    }
    return serialize(memory.conversations.find((row) => row._id === id && row.userId === userId));
  },

  async updateConversation(id, userId, patch) {
    if (mode === "mongo") {
      const row = await models.Conversation.findOneAndUpdate(
        { _id: id, userId },
        { $set: patch },
        { new: true }
      ).lean();
      return serialize(row);
    }
    const row = memory.conversations.find((item) => item._id === id && item.userId === userId);
    if (!row) return null;
    Object.assign(row, patch, { updatedAt: new Date().toISOString() });
    await persist();
    return serialize(row);
  },

  async deleteConversation(id, userId) {
    if (mode === "mongo") {
      const result = await models.Conversation.deleteOne({ _id: id, userId });
      if (!result.deletedCount) return false;
      await models.Message.deleteMany({ conversationId: id, userId });
      return true;
    }
    const before = memory.conversations.length;
    memory.conversations = memory.conversations.filter((row) => !(row._id === id && row.userId === userId));
    if (memory.conversations.length === before) return false;
    memory.messages = memory.messages.filter((row) => row.conversationId !== id);
    await persist();
    return true;
  },

  async listMessages(conversationId, userId) {
    if (mode === "mongo") {
      const rows = await models.Message.find({ conversationId, userId }).sort({ createdAt: 1 }).lean();
      return rows.map((row) => serialize(row));
    }
    return memory.messages
      .filter((row) => row.conversationId === conversationId && row.userId === userId)
      .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt))
      .map((row) => serialize(row));
  },

  async createMessage(doc) {
    const now = new Date().toISOString();
    const row = {
      _id: randomUUID(),
      rating: null,
      comment: "",
      demo: false,
      latencyMs: null,
      model: null,
      ...doc,
      createdAt: now,
      updatedAt: now,
    };
    if (mode === "mongo") {
      const created = await models.Message.create(row);
      return serialize(created);
    }
    memory.messages.push(row);
    await persist();
    return serialize(row);
  },

  async getMessage(id, userId) {
    if (mode === "mongo") {
      const row = await models.Message.findOne({ _id: id, userId }).lean();
      return serialize(row);
    }
    return serialize(memory.messages.find((row) => row._id === id && row.userId === userId));
  },

  async rateMessage(id, userId, rating, comment) {
    if (mode === "mongo") {
      const row = await models.Message.findOneAndUpdate(
        { _id: id, userId, role: "assistant" },
        { $set: { rating, comment } },
        { new: true }
      ).lean();
      return serialize(row);
    }
    const row = memory.messages.find((item) => item._id === id && item.userId === userId && item.role === "assistant");
    if (!row) return null;
    row.rating = rating;
    row.comment = comment;
    row.updatedAt = new Date().toISOString();
    await persist();
    return serialize(row);
  },

  async adminStats() {
    const start = new Date();
    start.setUTCHours(0, 0, 0, 0);

    if (mode === "mongo") {
      const [users, conversations, messages, messagesToday, ratingAgg, latencyAgg, recent, modelAgg, categoryAgg, feedbackRows] = await Promise.all([
        models.User.countDocuments(),
        models.Conversation.countDocuments(),
        models.Message.countDocuments(),
        models.Message.countDocuments({ createdAt: { $gte: start } }),
        models.Message.aggregate([
          { $match: { rating: { $gte: 1 } } },
          { $group: { _id: null, avg: { $avg: "$rating" }, count: { $sum: 1 } } },
        ]),
        models.Message.aggregate([
          { $match: { role: "assistant", latencyMs: { $type: "number" } } },
          { $group: { _id: null, avg: { $avg: "$latencyMs" } } },
        ]),
        models.User.find().sort({ createdAt: -1 }).limit(8).lean(),
        models.Message.aggregate([
          { $match: { role: "assistant", model: { $ne: null } } },
          { $group: { _id: "$model", count: { $sum: 1 } } },
          { $sort: { count: -1 } },
          { $limit: 8 },
        ]),
        models.Conversation.aggregate([
          { $group: { _id: "$category", count: { $sum: 1 } } },
          { $sort: { count: -1 } },
        ]),
        models.Message.find({ rating: { $gte: 1 } }).sort({ updatedAt: -1 }).limit(8).lean(),
      ]);
      const recentUsers = await Promise.all(
        recent.map(async (user) => ({
          ...serialize(user),
          messageCount: await models.Message.countDocuments({ userId: user._id }),
        }))
      );
      return {
        users,
        conversations,
        messages,
        messagesToday,
        ratingsCount: ratingAgg[0]?.count || 0,
        averageRating: ratingAgg[0] ? Number(ratingAgg[0].avg.toFixed(2)) : null,
        averageLatencyMs: latencyAgg[0] ? Math.round(latencyAgg[0].avg) : null,
        recentUsers,
        modelBreakdown: modelAgg.map((item) => ({ model: item._id, count: item.count })),
        categoryBreakdown: categoryAgg.map((item) => ({ category: item._id || "casual", count: item.count })),
        recentFeedback: feedbackRows.map((row) => ({
          id: row._id,
          rating: row.rating,
          comment: row.comment || "",
          model: row.model,
          updatedAt: row.updatedAt ? new Date(row.updatedAt).toISOString() : null,
        })),
      };
    }

    const rated = memory.messages.filter((row) => typeof row.rating === "number");
    const timed = memory.messages.filter((row) => row.role === "assistant" && typeof row.latencyMs === "number");
    const modelCounts = new Map();
    for (const row of memory.messages) {
      if (row.role === "assistant" && row.model) {
        modelCounts.set(row.model, (modelCounts.get(row.model) || 0) + 1);
      }
    }
    const categoryCounts = new Map();
    for (const conv of memory.conversations) {
      const cat = conv.category || "casual";
      categoryCounts.set(cat, (categoryCounts.get(cat) || 0) + 1);
    }
    const recentUsers = [...memory.users]
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
      .slice(0, 8)
      .map((user) => ({
        ...serialize(user),
        messageCount: memory.messages.filter((row) => row.userId === user._id).length,
      }));
    const recentFeedback = [...rated]
      .sort((a, b) => new Date(b.updatedAt || b.createdAt) - new Date(a.updatedAt || a.createdAt))
      .slice(0, 8)
      .map((row) => ({
        id: row._id,
        rating: row.rating,
        comment: row.comment || "",
        model: row.model,
        updatedAt: row.updatedAt ? new Date(row.updatedAt).toISOString() : null,
      }));
    return {
      users: memory.users.length,
      conversations: memory.conversations.length,
      messages: memory.messages.length,
      messagesToday: memory.messages.filter((row) => new Date(row.createdAt) >= start).length,
      ratingsCount: rated.length,
      averageRating: rated.length
        ? Number((rated.reduce((sum, row) => sum + row.rating, 0) / rated.length).toFixed(2))
        : null,
      averageLatencyMs: timed.length
        ? Math.round(timed.reduce((sum, row) => sum + row.latencyMs, 0) / timed.length)
        : null,
      recentUsers,
      modelBreakdown: [...modelCounts.entries()]
        .map(([model, count]) => ({ model, count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 8),
      categoryBreakdown: [...categoryCounts.entries()]
        .map(([category, count]) => ({ category, count }))
        .sort((a, b) => b.count - a.count),
      recentFeedback,
    };
  },
};
