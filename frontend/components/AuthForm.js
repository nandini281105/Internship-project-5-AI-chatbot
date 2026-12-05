"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import Logo from "@/components/Logo";
import { api, getToken, setToken } from "@/services/api";

export default function AuthForm({ mode }) {
  const isLogin = mode === "login";
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (getToken()) router.replace("/chat");
  }, [router]);

  async function onSubmit(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const payload = isLogin ? { email, password } : { name, email, password };
      const data = await api(isLogin ? "/api/auth/login" : "/api/auth/register", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      setToken(data.token);
      localStorage.setItem("harbor_theme", data.user?.preferences?.theme || "dark");
      document.documentElement.classList.toggle("dark", data.user?.preferences?.theme !== "light");
      router.push("/chat");
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto grid min-h-screen max-w-6xl items-center gap-10 px-6 py-10 md:grid-cols-2">
      <div>
        <Link href="/" className="mb-8 flex items-center gap-3">
          <Logo />
          <span className="font-serif text-2xl">Harbor</span>
        </Link>
        <h1 className="font-serif text-5xl leading-tight">
          {isLogin ? "Welcome back." : "Create your harbor."}
        </h1>
        <p className="mt-4 max-w-md text-mute">
          {isLogin
            ? "Sign in to continue a conversation or start a new one with a different model."
            : "Your chats, ratings, and display settings stay with this account."}
        </p>
      </div>

      <form onSubmit={onSubmit} className="panel space-y-4 rounded-3xl p-6">
        {!isLogin && (
          <label className="block text-sm">
            Name
            <input className="field mt-1" value={name} onChange={(event) => setName(event.target.value)} required minLength={2} />
          </label>
        )}
        <label className="block text-sm">
          Email
          <input className="field mt-1" type="email" value={email} onChange={(event) => setEmail(event.target.value)} required />
        </label>
        <label className="block text-sm">
          Password
          <input className="field mt-1" type="password" value={password} onChange={(event) => setPassword(event.target.value)} required minLength={isLogin ? 1 : 8} />
        </label>
        {error && <p className="text-sm text-[var(--danger)]">{error}</p>}
        <button className="btn btn-primary w-full" type="submit" disabled={busy}>
          {busy ? "Please wait…" : isLogin ? "Sign in" : "Create account"}
        </button>
        <p className="text-sm text-mute">
          {isLogin ? "New here?" : "Already registered?"}{" "}
          <Link href={isLogin ? "/register" : "/login"} className="underline">
            {isLogin ? "Create an account" : "Sign in"}
          </Link>
        </p>
      </form>
    </main>
  );
}
