import { z } from "zod";
import { isAllowedModel } from "../config/index.js";
import { parseBody } from "../middleware/validate.js";
import { generateReply } from "../services/ai.js";
import { emitChat, emitUser } from "../services/socket.js";
import { store } from "../services/store.js";

const categorySchema = z.enum(["casual", "professional", "creative", "technical"]);

function titleFrom(content) {
  const clean = content.replace(/\s+/g, " ").trim();
  if (!clean) return "New chat";
  return clean.length > 56 ? `${clean.slice(0, 56)}…` : clean;
}

async function ownedConversation(id, userId) {
  const conversation = await store.getConversation(id, userId);
  if (!conversation) {
    const error = new Error("Conversation not found.");
    error.status = 404;
    throw error;
  }
  return conversation;
}

async function replyTo(req, conversation, history, model, category) {
  const io = req.app.get("io");
  emitChat(io, conversation.id, { type: "typing", conversationId: conversation.id, typing: true }, req.user.sub);
  try {
    const user = await store.findUserWithSecretsById(req.user.sub);
    const result = await generateReply({
      message: history[history.length - 1]?.content || "",
      history,
      model,
      category,
      chatbotName: user?.preferences?.chatbotName || "Harbor",
      userProvider: user?.preferences || null,
    });
    const effectiveModel = result.model || model;
    const assistantMessage = await store.createMessage({
      conversationId: conversation.id,
      userId: req.user.sub,
      role: "assistant",
      content: result.content,
      model: effectiveModel,
      demo: result.demo,
      latencyMs: result.latencyMs,
    });
    const updated = await store.updateConversation(conversation.id, req.user.sub, {
      model: effectiveModel,
      category,
      updatedAt: new Date().toISOString(),
    });
    emitChat(io, conversation.id, { type: "message", message: assistantMessage }, req.user.sub);
    if (updated) emitChat(io, conversation.id, { type: "conversation", conversation: updated }, req.user.sub);
    return { assistantMessage, conversation: updated };
  } finally {
    emitChat(io, conversation.id, { type: "typing", conversationId: conversation.id, typing: false }, req.user.sub);
  }
}

export async function listConversations(req, res) {
  const conversations = await store.listConversations(req.user.sub);
  return res.json({ conversations });
}

export async function createConversation(req, res) {
  const body = parseBody(
    z.object({
      category: categorySchema.default("casual"),
      model: z.string().trim().default("gpt-4o-mini"),
    }),
    req.body
  );
  if (!isAllowedModel(body.model)) return res.status(400).json({ error: "Select a valid model." });
  const conversation = await store.createConversation({
    userId: req.user.sub,
    category: body.category,
    model: body.model,
  });
  emitUser(req.app.get("io"), req.user.sub, { type: "conversation", conversation });
  return res.status(201).json({ conversation });
}

export async function getConversation(req, res) {
  const conversation = await ownedConversation(req.params.id, req.user.sub);
  const messages = await store.listMessages(conversation.id, req.user.sub);
  return res.json({ conversation, messages });
}

export async function renameConversation(req, res) {
  const body = parseBody(
    z.object({
      title: z.string().trim().min(1, "Enter a title.").max(80, "Title is too long."),
    }),
    req.body
  );
  await ownedConversation(req.params.id, req.user.sub);
  const updated = await store.updateConversation(req.params.id, req.user.sub, {
    title: body.title,
  });
  if (!updated) return res.status(404).json({ error: "Conversation not found." });
  emitChat(req.app.get("io"), updated.id, { type: "conversation", conversation: updated }, req.user.sub);
  return res.json({ conversation: updated });
}

export async function removeConversation(req, res) {
  const removed = await store.deleteConversation(req.params.id, req.user.sub);
  if (!removed) return res.status(404).json({ error: "Conversation not found." });
  emitChat(req.app.get("io"), req.params.id, { type: "conversation:deleted", conversationId: req.params.id }, req.user.sub);
  return res.json({ ok: true });
}

export async function sendMessage(req, res) {
  const body = parseBody(
    z.object({
      content: z.string().trim().min(1, "Write a message first.").max(8000, "Message is too long."),
      model: z.string().trim().min(1, "Select a model."),
      category: categorySchema,
    }),
    req.body
  );
  if (!isAllowedModel(body.model)) return res.status(400).json({ error: "Select a valid model." });

  const conversation = await ownedConversation(req.params.id, req.user.sub);
  const userMessage = await store.createMessage({
    conversationId: conversation.id,
    userId: req.user.sub,
    role: "user",
    content: body.content,
    model: body.model,
  });

  const patch = {
    model: body.model,
    category: body.category,
    updatedAt: new Date().toISOString(),
  };
  if (!conversation.title || conversation.title === "New chat") patch.title = titleFrom(body.content);
  const titled = await store.updateConversation(conversation.id, req.user.sub, patch);

  const io = req.app.get("io");
  emitChat(io, conversation.id, { type: "message", message: userMessage }, req.user.sub);
  if (titled) emitChat(io, conversation.id, { type: "conversation", conversation: titled }, req.user.sub);

  const prior = await store.listMessages(conversation.id, req.user.sub);
  const history = prior.slice(-20).map((item) => ({ role: item.role, content: item.content }));

  try {
    const result = await replyTo(req, titled || conversation, history, body.model, body.category);
    return res.json({ userMessage, ...result });
  } catch (error) {
    error.payload = { userMessage, conversation: titled };
    throw error;
  }
}

export async function retryMessage(req, res) {
  const body = parseBody(
    z.object({
      messageId: z.string().min(1),
      model: z.string().trim().min(1, "Select a model."),
      category: categorySchema,
    }),
    req.body
  );
  if (!isAllowedModel(body.model)) return res.status(400).json({ error: "Select a valid model." });
  const conversation = await ownedConversation(req.params.id, req.user.sub);
  const prior = await store.listMessages(conversation.id, req.user.sub);
  const index = prior.findIndex((item) => item.id === body.messageId && item.role === "user");
  if (index === -1) return res.status(404).json({ error: "Message not found." });
  const history = prior.slice(0, index + 1).slice(-20).map((item) => ({ role: item.role, content: item.content }));
  const result = await replyTo(req, conversation, history, body.model, body.category);
  return res.json(result);
}

export async function rateMessage(req, res) {
  const body = parseBody(
    z.object({
      rating: z.number().int().min(1).max(5),
      comment: z.string().trim().max(500).optional().default(""),
    }),
    req.body
  );
  const message = await store.rateMessage(req.params.id, req.user.sub, body.rating, body.comment);
  if (!message) return res.status(404).json({ error: "Reply not found." });
  return res.json({ message });
}
