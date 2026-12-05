"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { io } from "socket.io-client";
import Logo from "@/components/Logo";
import RichText from "@/components/RichText";
import { API_URL, api, clearToken, getToken } from "@/services/api";

const FALLBACK_MODELS = [
  { id: "gpt-4o-mini", label: "GPT-4o mini", description: "Fast everyday chat (OpenAI)" },
  { id: "gpt-4o", label: "GPT-4o", description: "Strong general model (OpenAI)" },
  { id: "gpt-4.1-mini", label: "GPT-4.1 mini", description: "Efficient newer model (OpenAI)" },
  { id: "gpt-4.1", label: "GPT-4.1", description: "Higher quality replies (OpenAI)" },
  { id: "o4-mini", label: "o4-mini", description: "Compact reasoning model (OpenAI)" },
  { id: "gemini-2.5-flash", label: "Gemini 2.5 Flash", description: "Fast multimodal reasoning (Google)" },
  { id: "claude-3-5-sonnet-latest", label: "Claude 3.5 Sonnet", description: "Nuanced writing & code (Anthropic)" },
  { id: "llama-3.3-70b-versatile", label: "Llama 3.3 70B", description: "Fast open weights model (Groq)" },
];

const PROVIDER_DEFAULT_MODEL = {
  openai: "gpt-4o-mini",
  gemini: "gemini-2.5-flash",
  anthropic: "claude-3-5-sonnet-latest",
  groq: "llama-3.3-70b-versatile",
};

const FALLBACK_CATEGORIES = [
  { id: "casual", label: "Casual" },
  { id: "professional", label: "Professional" },
  { id: "creative", label: "Creative" },
  { id: "technical", label: "Technical" },
];

function splitModel(id, catalog) {
  const clean = (id || "").trim();
  if (!clean) return { modelChoice: catalog[0]?.id || "gpt-4o-mini", customModel: "" };
  if (catalog.some((item) => item.id === clean)) return { modelChoice: clean, customModel: "" };
  return { modelChoice: "custom", customModel: clean };
}

function formatTime(iso) {
  if (!iso) return "";
  return new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(new Date(iso));
}

function applyTheme(theme) {
  document.documentElement.classList.toggle("dark", theme !== "light");
  localStorage.setItem("harbor_theme", theme === "light" ? "light" : "dark");
}

export default function ChatApp() {
  const router = useRouter();
  const [user, setUser] = useState(null);
  const [conversations, setConversations] = useState([]);
  const [activeId, setActiveId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [models, setModels] = useState(FALLBACK_MODELS);
  const [categories, setCategories] = useState(FALLBACK_CATEGORIES);
  const [live, setLive] = useState(false);
  const [dbMode, setDbMode] = useState("");
  const [modelChoice, setModelChoice] = useState("gpt-4o-mini");
  const [customModel, setCustomModel] = useState("");
  const [category, setCategory] = useState("casual");
  const [input, setInput] = useState("");
  const [query, setQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [remoteTyping, setRemoteTyping] = useState(false);
  const [booting, setBooting] = useState(true);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsError, setSettingsError] = useState("");
  const [draft, setDraft] = useState(null);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [retryId, setRetryId] = useState(null);
  const [feedbackId, setFeedbackId] = useState(null);
  const [feedbackDraft, setFeedbackDraft] = useState("");
  const [renamingId, setRenamingId] = useState(null);
  const [renameDraft, setRenameDraft] = useState("");
  const bottomRef = useRef(null);
  const activeIdRef = useRef(null);
  const socketRef = useRef(null);

  const selectedModel = modelChoice === "custom" ? customModel.trim() : modelChoice;
  const modelMeta = models.find((item) => item.id === selectedModel);
  const active = conversations.find((item) => item.id === activeId) || null;

  const visibleConversations = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return conversations.filter((item) => {
      if (categoryFilter !== "all" && (item.category || "casual") !== categoryFilter) return false;
      if (needle && !item.title.toLowerCase().includes(needle)) return false;
      return true;
    });
  }, [conversations, query, categoryFilter]);

  useEffect(() => {
    activeIdRef.current = activeId;
  }, [activeId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: "end" });
  }, [messages, loading]);

  useEffect(() => {
    let cancelled = false;

    async function boot() {
      if (!getToken()) {
        router.replace("/login");
        return;
      }
      try {
        const [me, list, catalog, health] = await Promise.all([
          api("/api/auth/me"),
          api("/api/conversations"),
          api("/api/models"),
          api("/api/health"),
        ]);
        if (cancelled) return;
        const catalogModels = catalog.models?.length ? catalog.models : FALLBACK_MODELS;
        const prefs = me.user.preferences || {};
        const split = splitModel(prefs.model || "gpt-4o-mini", catalogModels);
        setUser(me.user);
        setConversations(list.conversations || []);
        setModels(catalogModels);
        setCategories(catalog.categories?.length ? catalog.categories : FALLBACK_CATEGORIES);
        setLive(Boolean(catalog.live));
        setDbMode(health.db || "");
        setModelChoice(split.modelChoice);
        setCustomModel(split.customModel);
        setCategory(prefs.category || "casual");
        applyTheme(prefs.theme || "dark");
      } catch (err) {
        if (err.status === 401) {
          clearToken();
          router.replace("/login");
          return;
        }
        setError(err.message);
      } finally {
        if (!cancelled) setBooting(false);
      }
    }

    boot();
    return () => {
      cancelled = true;
    };
  }, [router]);

  const userId = user?.id || "";

  useEffect(() => {
    if (!userId) return undefined;
    const socket = io(API_URL, { auth: { token: getToken() } });
    socketRef.current = socket;

    socket.on("chat:event", (event) => {
      if (event.type === "conversation" && event.conversation) {
        setConversations((current) => {
          const exists = current.some((item) => item.id === event.conversation.id);
          const next = exists
            ? current.map((item) => (item.id === event.conversation.id ? event.conversation : item))
            : [event.conversation, ...current];
          return next.sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
        });
      }
      if (event.type === "conversation:deleted" && event.conversationId) {
        setConversations((current) => current.filter((item) => item.id !== event.conversationId));
        if (activeIdRef.current === event.conversationId) {
          setActiveId(null);
          setMessages([]);
          setRemoteTyping(false);
        }
      }
      if (event.type === "typing" && event.conversationId === activeIdRef.current) {
        setRemoteTyping(Boolean(event.typing));
      }
      if (event.type === "message" && event.message?.conversationId === activeIdRef.current) {
        if (event.message.role === "assistant") setRemoteTyping(false);
        setMessages((current) => {
          if (current.some((item) => item.id === event.message.id)) return current;
          if (event.message.role === "user") {
            const tempIndex = current.findIndex((item) => item.pending && item.content === event.message.content);
            if (tempIndex >= 0) {
              const next = [...current];
              next[tempIndex] = event.message;
              return next;
            }
          }
          return [...current, event.message];
        });
      }
    });

    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, [userId]);

  useEffect(() => {
    const socket = socketRef.current;
    if (!socket || !activeId) return undefined;
    const join = () => socket.emit("join", { conversationId: activeId });
    if (socket.connected) join();
    socket.on("connect", join);
    return () => socket.off("connect", join);
  }, [activeId, userId]);

  function upsertConversation(conversation) {
    if (!conversation) return;
    setConversations((current) => {
      const exists = current.some((item) => item.id === conversation.id);
      const next = exists
        ? current.map((item) => (item.id === conversation.id ? { ...item, ...conversation } : item))
        : [conversation, ...current];
      return next.sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
    });
  }

  function startNewChat() {
    const prefs = user?.preferences || {};
    const split = splitModel(prefs.model || "gpt-4o-mini", models);
    setActiveId(null);
    setMessages([]);
    setError("");
    setRemoteTyping(false);
    setRetryId(null);
    setFeedbackId(null);
    setCategory(prefs.category || "casual");
    setModelChoice(split.modelChoice);
    setCustomModel(split.customModel);
    setSidebarOpen(false);
  }

  async function openConversation(id) {
    setError("");
    setRemoteTyping(false);
    setRetryId(null);
    setFeedbackId(null);
    setSidebarOpen(false);
    setActiveId(id);
    try {
      const data = await api(`/api/conversations/${id}`);
      setMessages(data.messages || []);
      setCategory(data.conversation.category || "casual");
      const split = splitModel(data.conversation.model || "gpt-4o-mini", models);
      setModelChoice(split.modelChoice);
      setCustomModel(split.customModel);
    } catch (err) {
      setError(err.message);
    }
  }

  async function removeConversation(id) {
    setError("");
    try {
      await api(`/api/conversations/${id}`, { method: "DELETE" });
      setConversations((current) => current.filter((item) => item.id !== id));
      if (activeId === id) startNewChat();
    } catch (err) {
      setError(err.message);
    }
  }

  async function saveRename(id) {
    const title = renameDraft.trim();
    if (!title) {
      setRenamingId(null);
      return;
    }
    setError("");
    try {
      const data = await api(`/api/conversations/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ title }),
      });
      upsertConversation(data.conversation);
      setRenamingId(null);
    } catch (err) {
      setError(err.message);
    }
  }

  async function ensureConversation() {
    if (activeId) return activeId;
    const created = await api("/api/conversations", {
      method: "POST",
      body: JSON.stringify({ model: selectedModel, category }),
    });
    setActiveId(created.conversation.id);
    upsertConversation(created.conversation);
    socketRef.current?.emit("join", { conversationId: created.conversation.id });
    return created.conversation.id;
  }

  async function sendContent(content, { retryMessageId } = {}) {
    const model = selectedModel;
    if (!model) {
      setError("Select a model before sending.");
      return;
    }
    setError("");
    setRetryId(null);
    setLoading(true);
    const tempId = `tmp-${Date.now()}`;
    if (!retryMessageId) {
      setMessages((current) => [
        ...current,
        { id: tempId, role: "user", content, createdAt: new Date().toISOString(), pending: true },
      ]);
      setInput("");
    }
    try {
      const conversationId = await ensureConversation();
      const path = retryMessageId
        ? `/api/conversations/${conversationId}/retry`
        : `/api/conversations/${conversationId}/messages`;
      const body = retryMessageId
        ? { messageId: retryMessageId, model, category }
        : { content, model, category };
      const result = await api(path, { method: "POST", body: JSON.stringify(body) });
      const incoming = [result.userMessage, result.assistantMessage].filter(Boolean);
      const ids = new Set(incoming.map((item) => item.id));
      setMessages((current) => {
        const kept = current.filter((item) => item.id !== tempId && !ids.has(item.id));
        return [...kept, ...incoming];
      });
      upsertConversation(result.conversation);
    } catch (err) {
      const saved = err.payload?.userMessage;
      if (saved) {
        setMessages((current) => {
          const withoutTemp = current.filter((item) => item.id !== tempId && item.id !== saved.id);
          return [...withoutTemp, saved];
        });
        upsertConversation(err.payload.conversation);
        setRetryId(saved.id);
      } else if (!retryMessageId) {
        setMessages((current) => current.map((item) => (item.id === tempId ? { ...item, pending: false, failed: true } : item)));
      }
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function onSend(event) {
    event.preventDefault();
    const content = input.trim();
    if (!content || loading) return;
    await sendContent(content);
  }

  async function rate(message, rating, commentOverride = null) {
    try {
      const comment = commentOverride !== null ? commentOverride : message.comment || "";
      const result = await api(`/api/messages/${message.id}/rating`, {
        method: "POST",
        body: JSON.stringify({ rating, comment }),
      });
      setMessages((current) => current.map((item) => (item.id === message.id ? result.message : item)));
      if (commentOverride !== null) {
        setFeedbackId(null);
        setFeedbackDraft("");
      } else {
        setFeedbackId(message.id);
        setFeedbackDraft(result.message.comment || "");
      }
    } catch (err) {
      setError(err.message);
    }
  }

  function openSettings() {
    const prefs = user.preferences || {};
    setSettingsError("");
    setDraft({
      chatbotName: prefs.chatbotName || "Harbor",
      theme: prefs.theme || "dark",
      category: prefs.category || "casual",
      model: prefs.model || "gpt-4o-mini",
      apiProvider: prefs.apiProvider || "auto",
      apiKey: "",
      apiBaseUrl: prefs.apiBaseUrl || "",
      clearApiKey: false,
    });
    setSettingsOpen(true);
  }

  async function saveSettings(event) {
    event.preventDefault();
    const cleanedModel = (draft.model || "").trim();
    if (!cleanedModel) {
      setSettingsError("Enter a default model id.");
      return;
    }
    setSavingPrefs(true);
    setSettingsError("");
    try {
      const payload = {
        chatbotName: draft.chatbotName,
        theme: draft.theme,
        category: draft.category,
        model: cleanedModel,
        apiProvider: draft.apiProvider,
        apiBaseUrl: draft.apiProvider === "custom" ? (draft.apiBaseUrl || "").trim() : "",
      };
      if (draft.apiKey.trim()) payload.apiKey = draft.apiKey.trim();
      if (draft.clearApiKey) payload.clearApiKey = true;

      const result = await api("/api/auth/preferences", {
        method: "PATCH",
        body: JSON.stringify(payload),
      });
      setUser(result.user);
      applyTheme(result.user.preferences.theme);
      setCategory(result.user.preferences.category);
      const split = splitModel(result.user.preferences.model, models);
      setModelChoice(split.modelChoice);
      setCustomModel(split.customModel);
      setSettingsOpen(false);
    } catch (err) {
      setSettingsError(err.message);
    } finally {
      setSavingPrefs(false);
    }
  }

  async function toggleTheme() {
    const next = user?.preferences?.theme === "light" ? "dark" : "light";
    applyTheme(next);
    try {
      const result = await api("/api/auth/preferences", {
        method: "PATCH",
        body: JSON.stringify({ theme: next }),
      });
      setUser(result.user);
    } catch (err) {
      setError(err.message);
    }
  }

  function logout() {
    socketRef.current?.disconnect();
    clearToken();
    router.push("/");
  }

  if (booting) {
    return (
      <main className="grid min-h-screen place-items-center">
        <div className="flex items-center gap-3">
          <Logo />
          <span className="font-serif text-2xl">Opening Harbor…</span>
        </div>
      </main>
    );
  }

  const botName = user?.preferences?.chatbotName || "Harbor";
  const isLive = live || Boolean(user?.preferences?.hasApiKey);

  return (
    <div className="flex h-screen overflow-hidden">
      {sidebarOpen && (
        <button className="fixed inset-0 z-20 bg-black/40 md:hidden" aria-label="Close menu" onClick={() => setSidebarOpen(false)} />
      )}
      <aside className={`panel fixed inset-y-0 left-0 z-30 flex w-[300px] flex-col border-y-0 border-l-0 p-4 transition md:static md:translate-x-0 ${sidebarOpen ? "translate-x-0" : "-translate-x-full"}`}>
        <div className="mb-4 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2">
            <Logo size={32} />
            <span className="font-serif text-xl">Harbor</span>
          </Link>
          <button className="btn btn-primary px-3 py-2 text-sm" type="button" onClick={startNewChat}>New</button>
        </div>
        <input className="field mb-2" placeholder="Search chats" value={query} onChange={(event) => setQuery(event.target.value)} />
        <div className="mb-3 flex flex-wrap gap-1">
          <button
            type="button"
            className={`chip text-xs ${categoryFilter === "all" ? "chip-on" : ""}`}
            onClick={() => setCategoryFilter("all")}
          >
            All
          </button>
          {categories.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`chip text-xs ${categoryFilter === item.id ? "chip-on" : ""}`}
              onClick={() => setCategoryFilter(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
        <div className="flex-1 space-y-1 overflow-y-auto">
          {visibleConversations.length === 0 && <p className="px-2 text-sm text-mute">No conversations yet.</p>}
          {visibleConversations.map((conversation) => (
            <div key={conversation.id} className={`group flex items-center rounded-2xl ${conversation.id === activeId ? "bg-[var(--accent-soft)]" : "hover:bg-[var(--accent-soft)]"}`}>
              {renamingId === conversation.id ? (
                <form
                  className="flex min-w-0 flex-1 items-center gap-1 px-2 py-1.5"
                  onSubmit={(event) => {
                    event.preventDefault();
                    saveRename(conversation.id);
                  }}
                >
                  <input
                    className="field py-1 text-sm"
                    value={renameDraft}
                    onChange={(event) => setRenameDraft(event.target.value)}
                    autoFocus
                    maxLength={80}
                  />
                  <button className="px-1.5 text-xs underline" type="submit">Save</button>
                  <button className="px-1 text-xs text-mute" type="button" onClick={() => setRenamingId(null)}>Cancel</button>
                </form>
              ) : (
                <>
                  <button className="min-w-0 flex-1 px-3 py-2 text-left" type="button" onClick={() => openConversation(conversation.id)}>
                    <span className="block truncate text-sm">{conversation.title}</span>
                    <span className="block truncate text-xs text-mute">
                      {conversation.category || "casual"} · {conversation.model}
                    </span>
                  </button>
                  <button
                    className="px-1.5 text-xs text-mute transition-opacity md:opacity-45 md:group-hover:opacity-100"
                    type="button"
                    onClick={() => {
                      setRenamingId(conversation.id);
                      setRenameDraft(conversation.title);
                    }}
                    aria-label="Rename conversation"
                  >
                    Rename
                  </button>
                  <button className="px-2 text-xs text-mute transition-opacity md:opacity-45 md:group-hover:opacity-100" type="button" onClick={() => removeConversation(conversation.id)} aria-label="Delete conversation">
                    Delete
                  </button>
                </>
              )}
            </div>
          ))}
        </div>
        <div className="mt-3 border-t border-[var(--line)] pt-3">
          <p className="truncate text-sm">{user?.name}</p>
          <p className="truncate text-xs text-mute">{user?.email}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button className="btn btn-ghost px-3 py-2 text-sm" type="button" onClick={openSettings}>Settings</button>
            {user?.role === "admin" && <Link className="btn btn-ghost px-3 py-2 text-sm" href="/admin">Admin</Link>}
            <button className="btn btn-ghost px-3 py-2 text-sm" type="button" onClick={logout}>Log out</button>
          </div>
        </div>
      </aside>

      <section className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center justify-between gap-3 px-4 py-3 md:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button className="btn btn-ghost px-3 py-2 md:hidden" type="button" onClick={() => setSidebarOpen(true)}>Menu</button>
            <div className="min-w-0">
              <h1 className="truncate font-serif text-2xl">{active?.title || "New chat"}</h1>
              <p className="truncate text-xs text-mute">
                {botName} · {isLive ? "Live model" : "Demo mode"}{dbMode ? ` · ${dbMode === "mongo" ? "MongoDB" : "local store"}` : ""}
              </p>
            </div>
          </div>
          <button className="btn btn-ghost px-3 py-2 text-sm" type="button" onClick={toggleTheme}>
            {user?.preferences?.theme === "light" ? "Dark" : "Light"}
          </button>
        </header>

        <div className="flex-1 overflow-y-auto px-4 md:px-8">
          <div className="mx-auto flex min-h-full max-w-3xl flex-col justify-end gap-4 py-4">
            {messages.length === 0 && !loading && (
              <div className="m-auto max-w-md text-center">
                <p className="font-serif text-4xl">What should we work on?</p>
                <p className="mt-3 text-mute">Choose a model below, pick a tone, and send a message. {botName} keeps the thread.</p>
              </div>
            )}
            {messages.map((message) => {
              const mine = message.role === "user";
              return (
                <article key={message.id} className={`flex ${mine ? "justify-end" : "justify-start"}`}>
                  <div className={`max-w-[85%] rounded-3xl px-4 py-3 ${mine ? "rounded-br-md bg-[var(--user)] text-[var(--user-ink)]" : "rounded-bl-md bg-[var(--accent-soft)]"}`}>
                    {!mine && (
                      <div className="mb-1 flex items-center gap-2 text-xs text-mute">
                        <span>{botName}</span>
                        {message.model && <span>{message.model}</span>}
                        {message.demo && <span>Demo</span>}
                      </div>
                    )}
                    {mine ? <p className="whitespace-pre-wrap">{message.content}</p> : <RichText text={message.content} />}
                    <div className={`mt-2 flex items-center gap-3 text-xs ${mine ? "opacity-70" : "text-mute"}`}>
                      <span>{message.pending ? "Sending…" : formatTime(message.createdAt)}</span>
                      {message.failed && (
                        <button type="button" className="underline" onClick={() => sendContent(message.content)}>Retry</button>
                      )}
                      {!mine && !message.pending && (
                        <div className="stars" role="group" aria-label="Rate this reply">
                          {[1, 2, 3, 4, 5].map((score) => (
                            <button
                              key={score}
                              type="button"
                              className={message.rating >= score ? "on" : ""}
                              aria-label={`${score} star${score > 1 ? "s" : ""}`}
                              onClick={() => rate(message, score)}
                            >
                              ★
                            </button>
                          ))}
                        </div>
                      )}
                      {!mine && !message.pending && message.rating && feedbackId !== message.id && (
                        <button
                          type="button"
                          className="underline"
                          onClick={() => {
                            setFeedbackId(message.id);
                            setFeedbackDraft(message.comment || "");
                          }}
                        >
                          {message.comment ? "Edit feedback" : "Add feedback"}
                        </button>
                      )}
                    </div>
                    {!mine && message.comment && feedbackId !== message.id && (
                      <p className="mt-1.5 text-xs text-mute">Feedback: {message.comment}</p>
                    )}
                    {!mine && feedbackId === message.id && message.rating && (
                      <form
                        className="mt-2 flex gap-2"
                        onSubmit={(event) => {
                          event.preventDefault();
                          rate(message, message.rating, feedbackDraft.trim());
                        }}
                      >
                        <input
                          className="field py-1.5 text-xs"
                          placeholder="Optional feedback on this reply"
                          value={feedbackDraft}
                          onChange={(event) => setFeedbackDraft(event.target.value)}
                          maxLength={500}
                        />
                        <button className="btn btn-primary px-3 py-1 text-xs" type="submit">Save</button>
                        <button className="btn btn-ghost px-3 py-1 text-xs" type="button" onClick={() => setFeedbackId(null)}>Cancel</button>
                      </form>
                    )}
                  </div>
                </article>
              );
            })}
            {(loading || remoteTyping) && (
              <div className="max-w-[200px] rounded-3xl rounded-bl-md bg-[var(--accent-soft)] px-4 py-3">
                <div className="typing" aria-label="Harbor is replying"><span /><span /><span /></div>
              </div>
            )}
            <div ref={bottomRef} />
          </div>
        </div>

        <form onSubmit={onSend} className="px-4 pb-4 md:px-8">
          <div className="panel mx-auto max-w-3xl rounded-3xl p-3">
            {error && (
              <p className="mb-2 flex flex-wrap items-center gap-3 px-2 text-sm text-[var(--danger)]">
                <span>{error}</span>
                {retryId && (
                  <button className="underline" type="button" onClick={() => sendContent(input, { retryMessageId: retryId })}>
                    Try again
                  </button>
                )}
              </p>
            )}
            {!isLive && (
              <p className="mb-2 px-2 text-xs text-mute">
                Demo mode is active.{" "}
                <button type="button" className="underline text-[var(--text)]" onClick={openSettings}>
                  Add your API key in Settings
                </button>{" "}
                (OpenAI, Gemini, Claude, or Groq) to get live AI answers.
              </p>
            )}
            <div className="mb-2 flex flex-wrap gap-2 px-1">
              {categories.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={`chip ${category === item.id ? "chip-on" : ""}`}
                  onClick={() => setCategory(item.id)}
                >
                  {item.label}
                </button>
              ))}
            </div>
            <label className="mb-2 block px-1 text-xs text-mute">
              Select a model
              <div className="mt-1 flex flex-col gap-2 sm:flex-row">
                <select className="field" value={modelChoice} onChange={(event) => setModelChoice(event.target.value)} aria-label="Select a model">
                  {models.map((item) => (
                    <option key={item.id} value={item.id}>{item.label}</option>
                  ))}
                  <option value="custom">Custom model…</option>
                </select>
                {modelChoice === "custom" && (
                  <input
                    className="field"
                    value={customModel}
                    placeholder="Model id, for example gpt-4o-mini"
                    onChange={(event) => setCustomModel(event.target.value)}
                    aria-label="Custom model id"
                  />
                )}
              </div>
              {modelMeta?.description && <span className="mt-1 block">{modelMeta.description}</span>}
              {modelChoice === "custom" && !customModel.trim() && (
                <span className="mt-1 block text-[var(--danger)]">Enter a custom model id or pick a preset model to send.</span>
              )}
            </label>
            <div className="flex items-end gap-2">
              <textarea
                className="field min-h-[52px] flex-1 resize-none"
                rows={2}
                placeholder={`Message ${botName}`}
                value={input}
                onChange={(event) => setInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey) {
                    event.preventDefault();
                    event.currentTarget.form?.requestSubmit();
                  }
                }}
              />
              <button className="btn btn-primary" type="submit" disabled={loading || !input.trim() || !selectedModel}>
                Send
              </button>
            </div>
          </div>
        </form>
      </section>

      {settingsOpen && draft && (
        <div className="fixed inset-0 z-40 grid place-items-center overflow-y-auto bg-black/45 p-4">
          <form onSubmit={saveSettings} className="panel w-full max-w-md space-y-4 rounded-3xl p-5">
            <div className="flex items-center justify-between">
              <h2 className="font-serif text-3xl">Settings</h2>
              <button className="btn btn-ghost px-3 py-2 text-sm" type="button" onClick={() => setSettingsOpen(false)}>Close</button>
            </div>
            <label className="block text-sm">
              Chatbot name
              <input className="field mt-1" value={draft.chatbotName} onChange={(event) => setDraft({ ...draft, chatbotName: event.target.value })} required maxLength={40} />
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-sm">
                Theme
                <select className="field mt-1" value={draft.theme} onChange={(event) => setDraft({ ...draft, theme: event.target.value })}>
                  <option value="dark">Dark</option>
                  <option value="light">Light</option>
                </select>
              </label>
              <label className="block text-sm">
                Default tone
                <select className="field mt-1" value={draft.category} onChange={(event) => setDraft({ ...draft, category: event.target.value })}>
                  {categories.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
                </select>
              </label>
            </div>
            <div className="space-y-3 rounded-2xl border border-[var(--line)] p-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium">AI Provider & API Key</span>
                {user?.preferences?.hasApiKey && !draft.clearApiKey && (
                  <button
                    type="button"
                    className="text-xs text-[var(--danger)] underline"
                    onClick={() => setDraft({ ...draft, apiKey: "", clearApiKey: true })}
                  >
                    Remove saved key
                  </button>
                )}
              </div>
              <label className="block text-xs text-mute">
                Provider
                <select
                  className="field mt-1 text-sm text-[var(--text)]"
                  value={draft.apiProvider}
                  onChange={(event) => {
                    const nextProvider = event.target.value;
                    const suggested = PROVIDER_DEFAULT_MODEL[nextProvider];
                    setDraft({
                      ...draft,
                      apiProvider: nextProvider,
                      model: suggested || draft.model,
                    });
                  }}
                >
                  <option value="auto">Auto-detect from key</option>
                  <option value="openai">OpenAI (GPT)</option>
                  <option value="gemini">Google Gemini</option>
                  <option value="anthropic">Anthropic Claude</option>
                  <option value="groq">Groq (Llama / Mixtral)</option>
                  <option value="custom">Custom OpenAI-compatible</option>
                </select>
              </label>
              <label className="block text-xs text-mute">
                API Key {user?.preferences?.hasApiKey && !draft.clearApiKey ? "(saved on account)" : ""}
                <input
                  className="field mt-1 text-sm text-[var(--text)]"
                  type="password"
                  autoComplete="off"
                  placeholder={user?.preferences?.hasApiKey && !draft.clearApiKey ? "Saved — paste a new key to replace" : "Paste sk-..., AIza..., sk-ant-..., or gsk_..."}
                  value={draft.apiKey}
                  onChange={(event) => {
                    const key = event.target.value;
                    let nextModel = draft.model;
                    if (draft.apiProvider === "auto") {
                      if (key.trim().startsWith("AIza")) nextModel = PROVIDER_DEFAULT_MODEL.gemini;
                      else if (key.trim().startsWith("sk-ant-")) nextModel = PROVIDER_DEFAULT_MODEL.anthropic;
                      else if (key.trim().startsWith("gsk_")) nextModel = PROVIDER_DEFAULT_MODEL.groq;
                      else if (key.trim().startsWith("sk-")) nextModel = PROVIDER_DEFAULT_MODEL.openai;
                    }
                    setDraft({ ...draft, apiKey: key, clearApiKey: false, model: nextModel });
                  }}
                />
              </label>
              {draft.apiProvider === "custom" && (
                <label className="block text-xs text-mute">
                  Base URL
                  <input
                    className="field mt-1 text-sm text-[var(--text)]"
                    placeholder="https://api.openai.com/v1"
                    value={draft.apiBaseUrl}
                    onChange={(event) => setDraft({ ...draft, apiBaseUrl: event.target.value })}
                  />
                </label>
              )}
            </div>
            <label className="block text-sm">
              Default model
              <input className="field mt-1" list="default-models" value={draft.model} onChange={(event) => setDraft({ ...draft, model: event.target.value })} required />
              <datalist id="default-models">
                {models.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
              </datalist>
            </label>
            {settingsError && <p className="text-sm text-[var(--danger)]">{settingsError}</p>}
            <button className="btn btn-primary w-full" type="submit" disabled={savingPrefs}>
              {savingPrefs ? "Saving…" : "Save settings"}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
