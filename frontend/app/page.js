import Link from "next/link";
import Logo from "@/components/Logo";

const features = [
  {
    title: "Pick the model",
    copy: "Choose an OpenAI, Claude, or Gemini preset, or type any model id before each message.",
  },
  {
    title: "Keep the thread",
    copy: "Messages stay attached to your account, so you can leave and come back to the same conversation.",
  },
  {
    title: "Live delivery",
    copy: "Socket.io pushes new messages into open tabs without a refresh, including replies still in flight.",
  },
];

export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-6xl flex-col px-6 py-6">
      <header className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Logo />
          <span className="font-serif text-2xl">Harbor</span>
        </div>
        <div className="flex gap-2">
          <Link href="/login" className="btn btn-ghost">Sign in</Link>
          <Link href="/register" className="btn btn-primary">Create account</Link>
        </div>
      </header>

      <section className="grid flex-1 items-center gap-12 py-16 md:grid-cols-[1.1fr_0.9fr]">
        <div>
          <p className="mb-4 text-sm uppercase tracking-[0.22em] text-mute">Conversational AI</p>
          <h1 className="font-serif text-5xl leading-tight md:text-6xl">
            Talk with a model that remembers the thread.
          </h1>
          <p className="mt-6 max-w-xl text-lg text-mute">
            Harbor is a real-time chat app. Sign in, choose a model, and keep the conversation. Ratings, themes, and an admin view sit beside the chat.
          </p>
          <div className="mt-8 flex gap-3">
            <Link href="/register" className="btn btn-primary">Start chatting</Link>
            <Link href="/login" className="btn btn-ghost">I already have an account</Link>
          </div>
        </div>

        <div className="panel rounded-3xl p-5">
          <div className="mb-4 flex items-center justify-between text-sm text-mute">
            <span>Casual · GPT-4o mini</span>
            <span>Live</span>
          </div>
          <div className="space-y-3">
            <div className="ml-auto max-w-[80%] rounded-2xl rounded-br-md bg-[var(--user)] px-4 py-3 text-[var(--user-ink)]">
              Summarize what this app can do in one sentence.
            </div>
            <div className="max-w-[85%] rounded-2xl rounded-bl-md bg-[var(--accent-soft)] px-4 py-3">
              Harbor lets you sign in, pick a model, and continue a saved conversation in real time.
            </div>
          </div>
        </div>
      </section>

      <section className="grid gap-4 pb-12 md:grid-cols-3">
        {features.map((feature) => (
          <article key={feature.title} className="panel rounded-3xl p-5">
            <h2 className="font-serif text-2xl">{feature.title}</h2>
            <p className="mt-2 text-mute">{feature.copy}</p>
          </article>
        ))}
      </section>
    </main>
  );
}
