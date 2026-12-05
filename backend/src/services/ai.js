import crypto from "crypto";
import { CATEGORIES, config } from "../config/index.js";

const cache = new Map();
const CACHE_TTL_MS = 10 * 60 * 1000;
const CACHE_LIMIT = 200;

function categoryPrompt(category) {
  return CATEGORIES.find((item) => item.id === category)?.prompt || CATEGORIES[0].prompt;
}

function systemPrompt({ chatbotName, category }) {
  return [
    `You are ${chatbotName}, a conversational assistant inside the Harbor chat app.`,
    categoryPrompt(category),
    "Use the conversation so far. If you do not know something, say so.",
    "Format replies in Markdown when it helps readability.",
  ].join(" ");
}

function cacheKey({ model, category, chatbotName, history, providerTag }) {
  const transcript = history.map((item) => `${item.role}:${item.content}`).join("\n");
  return crypto.createHash("sha256").update(`${providerTag}|${model}|${category}|${chatbotName}|${transcript}`).digest("hex");
}

function readCache(key) {
  const hit = cache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at > CACHE_TTL_MS) {
    cache.delete(key);
    return null;
  }
  return hit.value;
}

function writeCache(key, value) {
  cache.set(key, { at: Date.now(), value });
  if (cache.size <= CACHE_LIMIT) return;
  const oldest = cache.keys().next().value;
  cache.delete(oldest);
}

function safeMathReply(text) {
  const cleaned = text.toLowerCase().replace(/^(what is|calculate|compute|solve|=|\s)+/g, "").replace(/[?!.\s]+$/g, "");
  if (!/^[0-9+\-*/().%\s]{3,40}$/.test(cleaned) || !/[+\-*/%]/.test(cleaned)) return null;
  try {
    const value = Function(`"use strict"; return (${cleaned});`)();
    if (typeof value === "number" && Number.isFinite(value)) {
      return `${cleaned} = **${value}**`;
    }
  } catch {
    return null;
  }
  return null;
}

function demoReply({ message, model, category, chatbotName }) {
  const raw = message.replace(/\s+/g, " ").trim();
  const lower = raw.toLowerCase();
  const note = `\n\n_Offline demo reply (${model}, ${category}) — add an API key in **Settings** for full live AI responses._`;

  if (/^(hi|hello|hey|yo|hola|good (morning|afternoon|evening))\b/.test(lower)) {
    return `Hi! I'm **${chatbotName}**, doing well and ready to help. Add an API key in **Settings** (OpenAI, Gemini, Claude, or Groq) anytime to unlock live AI answers for any topic.${note}`;
  }

  if (/\bhow are you\b|\bhow('s| is) it going\b|\bhow do you do\b/.test(lower)) {
    return `I'm doing great, thanks for asking! How can I help you today?${note}`;
  }

  if (/^(thanks|thank you|thx|ty)\b/.test(lower)) {
    return `You're welcome! Let me know if you need anything else.${note}`;
  }

  if (/\bchatgpt\b/.test(lower)) {
    return [
      "Here is how to use ChatGPT effectively:",
      "- **Be specific**: Include your goal, audience, and format (for example, \"Explain X in 5 bullet points for a beginner\").",
      "- **Give context**: Paste relevant text, code, or constraints so the answer fits your situation.",
      "- **Iterate**: Ask follow-ups like \"make it shorter\", \"give an example\", or \"check for edge cases\".",
      "- **Verify important facts**: Double-check dates, numbers, and code before using them in production.",
    ].join("\n") + note;
  }

  if (/\b(api key|live|setup|connect|gemini|openai|claude|groq)\b/.test(lower)) {
    return [
      `To enable live AI replies in **${chatbotName}**:`,
      "- Open **Settings** in the bottom-left sidebar.",
      "- Choose a provider (**OpenAI**, **Google Gemini**, **Anthropic Claude**, or **Groq**) and paste your API key.",
      "- Click **Save settings**, then send your message again.",
    ].join("\n") + note;
  }

  const math = safeMathReply(raw);
  if (math) return `${math}${note}`;

  const snippet = raw.slice(0, 200);
  return [
    `**${chatbotName}** cannot answer general open-ended questions like “${snippet}” until a live AI provider key is connected.`,
    "",
    "Open **Settings → AI Provider & API Key** in the sidebar and paste an API key (for example a free **Google Gemini** or **Groq** key, or an **OpenAI** / **Claude** key), then click **Save settings**.",
  ].join("\n");
}

function parseJsonSafe(text) {
  try {
    return text ? JSON.parse(text) : null;
  } catch {
    return null;
  }
}

function providerError(message, status = 502) {
  const error = new Error(message);
  error.status = status;
  return error;
}

async function callAnthropic({ model, system, history, category, apiKey }) {
  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      max_tokens: 1200,
      temperature: category === "creative" ? 0.9 : 0.4,
      system,
      messages: history,
    }),
    signal: AbortSignal.timeout(30000),
  });
  const text = await response.text();
  const data = parseJsonSafe(text);
  if (!response.ok) {
    throw providerError(data?.error?.message || text.slice(0, 240) || `HTTP ${response.status}`);
  }
  const content = data?.content?.map((part) => part.text || "").join("").trim();
  if (!content) throw providerError("The model returned an empty reply.");
  return content;
}

async function callGemini({ model, system, history, category, apiKey }) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: history.map((item) => ({
        role: item.role === "assistant" ? "model" : "user",
        parts: [{ text: item.content }],
      })),
      generationConfig: {
        temperature: category === "creative" ? 0.9 : 0.4,
        maxOutputTokens: 1200,
      },
    }),
    signal: AbortSignal.timeout(30000),
  });
  const text = await response.text();
  const data = parseJsonSafe(text);
  if (!response.ok) {
    throw providerError(data?.error?.message || text.slice(0, 240) || `HTTP ${response.status}`);
  }
  const content = data?.candidates?.[0]?.content?.parts?.map((part) => part.text || "").join("").trim();
  if (!content) throw providerError("The model returned an empty reply.");
  return content;
}

async function postCompletion(body, { apiKey, baseUrl }) {
  const response = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(30000),
  });
  const text = await response.text();
  const data = parseJsonSafe(text);
  return { response, data, text };
}

function detectProviderFromKey(apiKey) {
  if (apiKey.startsWith("sk-ant-")) return "anthropic";
  if (apiKey.startsWith("AIza")) return "gemini";
  if (apiKey.startsWith("gsk_")) return "groq";
  return "openai";
}

function normalizeModelForProvider(provider, model) {
  if (provider === "anthropic" && !model.startsWith("claude-")) return "claude-3-5-sonnet-latest";
  if (provider === "gemini" && !model.startsWith("gemini-")) return "gemini-2.5-flash";
  if (provider === "groq" && /^(gpt-|o\d|claude-|gemini-)/.test(model)) return "llama-3.3-70b-versatile";
  if (provider === "openai" && /^(claude-|gemini-|llama-|mixtral-)/.test(model)) return "gpt-4o-mini";
  return model;
}

function resolveProvider(model, userProvider) {
  const userKey = (userProvider?.apiKey || "").trim();
  const prefProvider = userProvider?.apiProvider || "auto";
  const userBaseUrl = (userProvider?.apiBaseUrl || "").trim().replace(/\/$/, "");

  if (userKey) {
    let provider = prefProvider;
    if (provider === "auto") {
      if (model.startsWith("claude-") && userKey.startsWith("sk-ant-")) provider = "anthropic";
      else if (model.startsWith("gemini-") && userKey.startsWith("AIza")) provider = "gemini";
      else if (userKey.startsWith("gsk_")) provider = "groq";
      else provider = detectProviderFromKey(userKey);
    }
    const baseUrl =
      provider === "groq"
        ? "https://api.groq.com/openai/v1"
        : provider === "custom"
          ? userBaseUrl || config.openaiBaseUrl
          : config.openaiBaseUrl;
    return {
      provider,
      apiKey: userKey,
      baseUrl,
      targetModel: provider === "custom" ? model : normalizeModelForProvider(provider, model),
    };
  }

  if (model.startsWith("claude-") && config.anthropicKey) {
    return { provider: "anthropic", apiKey: config.anthropicKey, baseUrl: "", targetModel: model };
  }
  if (model.startsWith("gemini-") && config.geminiKey) {
    return { provider: "gemini", apiKey: config.geminiKey, baseUrl: "", targetModel: model };
  }
  if ((model.startsWith("llama-") || model.startsWith("mixtral-")) && config.groqKey) {
    return { provider: "groq", apiKey: config.groqKey, baseUrl: "https://api.groq.com/openai/v1", targetModel: model };
  }
  if (config.openaiKey) {
    return { provider: "openai", apiKey: config.openaiKey, baseUrl: config.openaiBaseUrl, targetModel: model };
  }
  if (config.geminiKey) {
    return { provider: "gemini", apiKey: config.geminiKey, baseUrl: "", targetModel: normalizeModelForProvider("gemini", model) };
  }
  if (config.groqKey) {
    return { provider: "groq", apiKey: config.groqKey, baseUrl: "https://api.groq.com/openai/v1", targetModel: normalizeModelForProvider("groq", model) };
  }
  if (config.anthropicKey) {
    return { provider: "anthropic", apiKey: config.anthropicKey, baseUrl: "", targetModel: normalizeModelForProvider("anthropic", model) };
  }
  return { provider: "demo", apiKey: "", baseUrl: "", targetModel: model };
}

export async function generateReply({ message, history, model, category, chatbotName, userProvider }) {
  const started = Date.now();
  const resolved = resolveProvider(model, userProvider);
  if (resolved.provider === "demo") {
    return {
      content: demoReply({ message, model, category, chatbotName }),
      model,
      demo: true,
      latencyMs: Date.now() - started,
      cached: false,
    };
  }

  const providerTag = crypto.createHash("sha256").update(`${resolved.provider}:${resolved.baseUrl}:${resolved.apiKey}`).digest("hex").slice(0, 12);
  const key = cacheKey({ model: resolved.targetModel, category, chatbotName, history, providerTag });
  const cached = readCache(key);
  if (cached) {
    return { content: cached, model: resolved.targetModel, demo: false, latencyMs: Date.now() - started, cached: true };
  }

  const system = systemPrompt({ chatbotName, category });
  let content;
  try {
    if (resolved.provider === "anthropic") {
      content = await callAnthropic({ model: resolved.targetModel, system, history, category, apiKey: resolved.apiKey });
    } else if (resolved.provider === "gemini") {
      content = await callGemini({ model: resolved.targetModel, system, history, category, apiKey: resolved.apiKey });
    } else {
      const body = {
        model: resolved.targetModel,
        messages: [{ role: "system", content: system }, ...history],
      };
      if (!/^o\d/.test(resolved.targetModel)) {
        body.temperature = category === "creative" ? 0.9 : 0.4;
        body.max_tokens = 1200;
      } else {
        body.max_completion_tokens = 1200;
      }

      let { response, data, text } = await postCompletion(body, resolved);
      if (!response.ok && text.includes("max_completion_tokens") && body.max_tokens) {
        const retryBody = { ...body, max_completion_tokens: body.max_tokens };
        delete retryBody.max_tokens;
        delete retryBody.temperature;
        ({ response, data, text } = await postCompletion(retryBody, resolved));
      }
      if (!response.ok) {
        throw providerError(data?.error?.message || text.slice(0, 240) || `HTTP ${response.status}`);
      }
      content = data?.choices?.[0]?.message?.content?.trim();
      if (!content) throw providerError("The model returned an empty reply.");
    }
  } catch (error) {
    if (error.status) throw error;
    const timedOut = error.name === "TimeoutError" || error.name === "AbortError";
    throw providerError(timedOut ? "The model timed out. Try again." : "The AI provider could not be reached.");
  }

  writeCache(key, content);
  return { content, model: resolved.targetModel, demo: false, latencyMs: Date.now() - started, cached: false };
}
