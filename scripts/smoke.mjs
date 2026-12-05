import { io } from "socket.io-client";

const base = "http://localhost:4000";
const email = `ada${Date.now()}@example.com`;

async function request(path, { method = "GET", token, body } = {}) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: {
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const payload = await response.json().catch(() => ({}));
  return { status: response.status, payload };
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

const health = await request("/api/health");
assert(health.status === 200 && health.payload.ok, "health failed");

const registered = await request("/api/auth/register", {
  method: "POST",
  body: { name: "Ada Lovelace", email, password: "password123" },
});
assert(registered.status === 201, `register ${registered.status}`);
const token = registered.payload.token;

const duplicate = await request("/api/auth/register", {
  method: "POST",
  body: { name: "Ada Lovelace", email, password: "password123" },
});
assert(duplicate.status === 409, "duplicate email should be rejected");

const badLogin = await request("/api/auth/login", {
  method: "POST",
  body: { email, password: "not-the-password" },
});
assert(badLogin.status === 401, "bad password should fail");

const created = await request("/api/conversations", {
  method: "POST",
  token,
  body: { model: "gpt-4o-mini", category: "technical" },
});
const conversationId = created.payload.conversation.id;

const socket = io(base, { auth: { token } });
await new Promise((resolve, reject) => {
  socket.on("connect", resolve);
  socket.on("connect_error", reject);
});
await new Promise((resolve) => socket.emit("join", { conversationId }, resolve));
const socketResult = new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error("socket timed out")), 8000);
  socket.on("chat:event", (event) => {
    if (event.type === "message" && event.message.role === "assistant") {
      clearTimeout(timer);
      resolve(event.message);
    }
  });
});

const sent = await request(`/api/conversations/${conversationId}/messages`, {
  method: "POST",
  token,
  body: { content: "Explain a hash map in two sentences.", model: "gpt-4.1", category: "technical" },
});
assert(sent.status === 200, `send failed ${sent.status} ${sent.payload.error}`);
assert(sent.payload.assistantMessage.demo === true, "expected demo reply");
assert(sent.payload.assistantMessage.model === "gpt-4.1", "model was not stored");
assert(sent.payload.conversation.title.toLowerCase().includes("hash map"), "title was not set");
const pushed = await socketResult;
socket.close();
assert(pushed.id === sent.payload.assistantMessage.id, "socket missed the assistant message");

const rated = await request(`/api/messages/${sent.payload.assistantMessage.id}/rating`, {
  method: "POST",
  token,
  body: { rating: 4, comment: "useful" },
});
assert(rated.payload.message.rating === 4, "rating failed");

const history = await request(`/api/conversations/${conversationId}`, { token });
assert(history.payload.messages.length === 2, "history length");

const renamed = await request(`/api/conversations/${conversationId}`, {
  method: "PATCH",
  token,
  body: { title: "Hash map notes" },
});
assert(renamed.status === 200 && renamed.payload.conversation.title === "Hash map notes", "rename failed");

const emptyModelPref = await request("/api/auth/preferences", {
  method: "PATCH",
  token,
  body: { model: "" },
});
assert(emptyModelPref.status === 400, "empty model preference should be rejected");

const savedKeyPref = await request("/api/auth/preferences", {
  method: "PATCH",
  token,
  body: { apiProvider: "gemini", apiKey: "AIza-test-secret-1234", model: "gemini-2.5-flash" },
});
assert(savedKeyPref.status === 200, "saving apiKey pref failed");
assert(savedKeyPref.payload.user.preferences.hasApiKey === true, "hasApiKey should be true");
assert(!("apiKey" in savedKeyPref.payload.user.preferences), "raw apiKey should never be returned");

const meAfterKey = await request("/api/auth/me", { token });
assert(meAfterKey.payload.user.preferences.hasApiKey === true, "me should keep hasApiKey true");
assert(!("apiKey" in meAfterKey.payload.user.preferences), "me must not leak apiKey");

const loginAfterKey = await request("/api/auth/login", {
  method: "POST",
  body: { email, password: "password123" },
});
assert(loginAfterKey.status === 200 && loginAfterKey.payload.user.preferences.hasApiKey === true, "login should keep hasApiKey true");
assert(!("apiKey" in loginAfterKey.payload.user.preferences), "login must not leak apiKey");

const clearedKeyPref = await request("/api/auth/preferences", {
  method: "PATCH",
  token,
  body: { clearApiKey: true, apiProvider: "auto", model: "gpt-4o-mini" },
});
assert(clearedKeyPref.status === 200 && clearedKeyPref.payload.user.preferences.hasApiKey === false, "clearApiKey failed");

const forbidden = await request("/api/admin/stats", { token });
assert(forbidden.status === 403, "non-admin should be blocked");

const existingAdmin = await request("/api/auth/login", {
  method: "POST",
  body: { email: "admin@harbor.local", password: "password123" },
});
const adminToken =
  existingAdmin.status === 200
    ? existingAdmin.payload.token
    : (
        await request("/api/auth/register", {
          method: "POST",
          body: { name: "Harbor Admin", email: "admin@harbor.local", password: "password123" },
        })
      ).payload.token;
assert(Boolean(adminToken), "admin auth failed");
const stats = await request("/api/admin/stats", { token: adminToken });
assert(stats.status === 200 && stats.payload.users >= 2, "admin stats failed");
assert(Array.isArray(stats.payload.modelBreakdown) && Array.isArray(stats.payload.categoryBreakdown), "admin breakdowns missing");

const badModel = await request(`/api/conversations/${conversationId}/messages`, {
  method: "POST",
  token,
  body: { content: "hello", model: "not a model", category: "casual" },
});
assert(badModel.status === 400, "invalid model should be rejected");

console.log("smoke ok", {
  db: health.payload.db,
  live: health.payload.live,
  socketModel: pushed.model,
  users: stats.payload.users,
  averageRating: stats.payload.averageRating,
});
process.exit(0);
