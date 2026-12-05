import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { z } from "zod";
import { CATEGORIES, MODELS, config, hasLiveProvider, isAllowedModel } from "../config/index.js";
import { parseBody } from "../middleware/validate.js";
import { store } from "../services/store.js";

const credentials = {
  name: z.string().trim().min(2, "Name must be at least 2 characters.").max(80),
  email: z.string().trim().email("Enter a valid email.").max(160).transform((value) => value.toLowerCase()),
  password: z.string().min(8, "Password must be at least 8 characters.").max(100),
};

function signToken(user) {
  return jwt.sign({ sub: user.id, role: user.role }, config.jwtSecret, { expiresIn: "7d" });
}

function publicUser(user) {
  if (!user) return null;
  const { passwordHash, ...safe } = user;
  if (safe.preferences) {
    const hasApiKey = Boolean(safe.preferences.apiKey);
    const { apiKey, ...restPrefs } = safe.preferences;
    safe.preferences = {
      apiProvider: "auto",
      apiBaseUrl: "",
      ...restPrefs,
      hasApiKey,
    };
  }
  return safe;
}

export async function register(req, res) {
  const body = parseBody(z.object(credentials), req.body);
  const existing = await store.findUserByEmail(body.email);
  if (existing) {
    return res.status(409).json({ error: "An account with that email already exists." });
  }
  const passwordHash = await bcrypt.hash(body.password, 10);
  const role = config.adminEmail && body.email === config.adminEmail ? "admin" : "user";
  const user = await store.createUser({
    name: body.name,
    email: body.email,
    passwordHash,
    role,
  });
  return res.status(201).json({ token: signToken(user), user: publicUser(user) });
}

export async function login(req, res) {
  const body = parseBody(z.object({ email: credentials.email, password: z.string().min(1) }), req.body);
  const user = await store.findUserByEmail(body.email);
  const hash = user?.passwordHash || "$2a$10$7EqJtq98hPqEX7fNZaFWoOHiC0z1kA1vQd7oG1i1o1o1o1o1o1o1e";
  const matches = await bcrypt.compare(body.password, hash).catch(() => false);
  if (!user || !matches) {
    return res.status(401).json({ error: "Email or password is incorrect." });
  }
  return res.json({ token: signToken(user), user: publicUser(user) });
}

export async function me(req, res) {
  const user = await store.findUserById(req.user.sub);
  if (!user) return res.status(401).json({ error: "Account not found." });
  return res.json({ user });
}

export async function updatePreferences(req, res) {
  const body = parseBody(
    z
      .object({
        chatbotName: z.string().trim().min(1).max(40).optional(),
        theme: z.enum(["light", "dark"]).optional(),
        category: z.enum(["casual", "professional", "creative", "technical"]).optional(),
        model: z.string().trim().min(1, "Select a valid model.").optional(),
        apiProvider: z.enum(["auto", "openai", "gemini", "anthropic", "groq", "custom"]).optional(),
        apiKey: z.string().trim().max(300).optional(),
        apiBaseUrl: z.string().trim().max(300).optional(),
        clearApiKey: z.boolean().optional(),
      })
      .refine((value) => Object.keys(value).length > 0, {
        message: "Choose at least one setting to update.",
      }),
    req.body
  );
  if (body.model && !isAllowedModel(body.model)) {
    return res.status(400).json({ error: "That model id is not allowed." });
  }
  if (body.apiBaseUrl && !/^https?:\/\/.+/.test(body.apiBaseUrl)) {
    return res.status(400).json({ error: "Base URL must start with http:// or https://." });
  }
  if (!body.clearApiKey && body.apiKey === "") {
    delete body.apiKey;
  }
  const user = await store.updatePreferences(req.user.sub, body);
  if (!user) return res.status(401).json({ error: "Account not found." });
  return res.json({ user });
}

export function catalog(req, res) {
  return res.json({
    models: MODELS,
    categories: CATEGORIES.map(({ id, label }) => ({ id, label })),
    live: hasLiveProvider(),
  });
}
