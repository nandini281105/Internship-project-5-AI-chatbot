import dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.join(__dirname, "../../.env") });

export const MODELS = [
  { id: "gpt-4o-mini", label: "GPT-4o mini", description: "Fast everyday chat (OpenAI)" },
  { id: "gpt-4o", label: "GPT-4o", description: "Strong general model (OpenAI)" },
  { id: "gpt-4.1-mini", label: "GPT-4.1 mini", description: "Efficient newer model (OpenAI)" },
  { id: "gpt-4.1", label: "GPT-4.1", description: "Higher quality replies (OpenAI)" },
  { id: "o4-mini", label: "o4-mini", description: "Compact reasoning model (OpenAI)" },
  { id: "gemini-2.5-flash", label: "Gemini 2.5 Flash", description: "Fast multimodal reasoning (Google)" },
  { id: "claude-3-5-sonnet-latest", label: "Claude 3.5 Sonnet", description: "Nuanced writing & code (Anthropic)" },
  { id: "llama-3.3-70b-versatile", label: "Llama 3.3 70B", description: "Fast open weights model (Groq)" },
];

export const CATEGORIES = [
  {
    id: "casual",
    label: "Casual",
    prompt: "Talk like a warm, concise friend. Use plain language and short paragraphs.",
  },
  {
    id: "professional",
    label: "Professional",
    prompt: "Be precise and professional. Lead with the answer, then give only the context that helps.",
  },
  {
    id: "creative",
    label: "Creative",
    prompt: "Be imaginative and specific. Offer original ideas, images, and alternatives.",
  },
  {
    id: "technical",
    label: "Technical",
    prompt: "Be a careful technical assistant. Explain tradeoffs and give concrete steps when asked.",
  },
];

const knownModels = new Set(MODELS.map((model) => model.id));

export function isAllowedModel(model) {
  return knownModels.has(model) || /^[a-zA-Z0-9._:-]{2,80}$/.test(model);
}

export const config = {
  port: Number(process.env.PORT) || 4000,
  clientOrigin: process.env.CLIENT_ORIGIN || "http://localhost:3000",
  jwtSecret: process.env.JWT_SECRET || "harbor-dev-secret-change-before-deploy",
  mongoUri: process.env.MONGODB_URI || "",
  openaiKey: process.env.OPENAI_API_KEY || "",
  openaiBaseUrl: (process.env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, ""),
  anthropicKey: process.env.ANTHROPIC_API_KEY || "",
  geminiKey: process.env.GEMINI_API_KEY || "",
  groqKey: process.env.GROQ_API_KEY || "",
  adminEmail: (process.env.ADMIN_EMAIL || "").trim().toLowerCase(),
};

export function hasLiveProvider() {
  return Boolean(config.openaiKey || config.anthropicKey || config.geminiKey || config.groqKey);
}
