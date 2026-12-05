"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import Logo from "@/components/Logo";
import { api, clearToken, getToken } from "@/services/api";

function Stat({ label, value }) {
  return (
    <article className="panel rounded-3xl p-5">
      <p className="text-sm text-mute">{label}</p>
      <p className="mt-2 font-serif text-4xl">{value}</p>
    </article>
  );
}

export default function AdminDashboard() {
  const router = useRouter();
  const [report, setReport] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!getToken()) {
      router.replace("/login");
      return;
    }
    api("/api/admin/stats")
      .then(setReport)
      .catch((err) => {
        if (err.status === 401) {
          clearToken();
          router.replace("/login");
          return;
        }
        setError(err.message);
      });
  }, [router]);

  return (
    <main className="mx-auto min-h-screen max-w-5xl px-6 py-8">
      <header className="mb-8 flex items-center justify-between">
        <Link href="/chat" className="flex items-center gap-3">
          <Logo />
          <span className="font-serif text-2xl">Harbor admin</span>
        </Link>
        <Link href="/chat" className="btn btn-ghost">Back to chat</Link>
      </header>
      {error && <p className="text-[var(--danger)]">{error}</p>}
      {!report && !error && <p className="text-mute">Loading activity…</p>}
      {report && (
        <>
          <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="People" value={report.users} />
            <Stat label="Conversations" value={report.conversations} />
            <Stat label="Messages" value={report.messages} />
            <Stat label="Messages today" value={report.messagesToday} />
            <Stat label="Average rating" value={report.averageRating ?? "—"} />
            <Stat label="Ratings" value={report.ratingsCount} />
            <Stat label="Avg reply (ms)" value={report.averageLatencyMs ?? "—"} />
            <Stat label="Storage" value={report.db === "mongo" ? "MongoDB" : "File"} />
          </section>
          <section className="mt-6 grid gap-4 md:grid-cols-2">
            <article className="panel rounded-3xl p-5">
              <h2 className="font-serif text-xl">Model usage</h2>
              {report.modelBreakdown?.length ? (
                <ul className="mt-3 space-y-2 text-sm">
                  {report.modelBreakdown.map((item) => (
                    <li key={item.model} className="flex items-center justify-between border-b border-[var(--line)] pb-1.5 last:border-b-0">
                      <span className="truncate">{item.model}</span>
                      <span className="text-mute">{item.count} replies</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-3 text-sm text-mute">No assistant replies yet.</p>
              )}
            </article>
            <article className="panel rounded-3xl p-5">
              <h2 className="font-serif text-xl">Chat categories</h2>
              {report.categoryBreakdown?.length ? (
                <ul className="mt-3 space-y-2 text-sm">
                  {report.categoryBreakdown.map((item) => (
                    <li key={item.category} className="flex items-center justify-between border-b border-[var(--line)] pb-1.5 last:border-b-0">
                      <span className="capitalize">{item.category}</span>
                      <span className="text-mute">{item.count} chats</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-3 text-sm text-mute">No conversations yet.</p>
              )}
            </article>
          </section>

          <section className="panel mt-6 overflow-x-auto rounded-3xl">
            <table className="w-full text-left text-sm">
              <thead className="text-mute">
                <tr>
                  <th className="px-4 py-3 font-medium">Name</th>
                  <th className="px-4 py-3 font-medium">Email</th>
                  <th className="px-4 py-3 font-medium">Role</th>
                  <th className="px-4 py-3 font-medium">Messages</th>
                  <th className="px-4 py-3 font-medium">Joined</th>
                </tr>
              </thead>
              <tbody>
                {report.recentUsers.map((person) => (
                  <tr key={person.id} className="border-t border-[var(--line)]">
                    <td className="px-4 py-3">{person.name}</td>
                    <td className="px-4 py-3">{person.email}</td>
                    <td className="px-4 py-3">{person.role}</td>
                    <td className="px-4 py-3">{person.messageCount}</td>
                    <td className="px-4 py-3">{new Date(person.createdAt).toLocaleDateString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          {report.recentFeedback?.length > 0 && (
            <section className="panel mt-6 rounded-3xl p-5">
              <h2 className="font-serif text-xl">Recent feedback</h2>
              <ul className="mt-3 space-y-2 text-sm">
                {report.recentFeedback.map((entry) => (
                  <li key={entry.id} className="flex flex-wrap items-baseline justify-between gap-2 border-t border-[var(--line)] pt-2 first:border-t-0 first:pt-0">
                    <div>
                      <span className="mr-2 text-[#d29a45]">{"★".repeat(entry.rating)}</span>
                      <span>{entry.comment || "Rated without comment"}</span>
                    </div>
                    <span className="text-xs text-mute">{entry.model || "unknown"}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <p className="mt-4 text-sm text-mute">
            {report.live ? "Live model replies are enabled." : "The server is in demo mode until an API key is set."}
          </p>
        </>
      )}
    </main>
  );
}
