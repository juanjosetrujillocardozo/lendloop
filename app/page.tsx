"use client";
import { SignInButton, UserButton } from "@clerk/nextjs";
import { Authenticated, AuthLoading, Unauthenticated, useQuery } from "convex/react";
import { Board } from "@/components/board";
import { api } from "@/convex/_generated/api";

function PublicTools() {
  const tools = useQuery(api.tools.listPublic);
  if (!tools) return <p className="text-soft">Loading tools…</p>;
  if (!tools.length) return <p className="card">No tools listed yet. Sign in and add the first one.</p>;
  return (
    <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {tools.map((t, i) => (
        <li key={i} className="card flex items-center justify-between gap-3">
          <span className="min-w-0 break-words font-medium">{t.name}</span>
          <span className="text-sm text-soft">{t.category}</span>
        </li>
      ))}
    </ul>
  );
}

export default function Home() {
  return (
    <div className="mx-auto max-w-5xl px-4 pb-16">
      <header className="flex min-h-16 items-center justify-between">
        <span className="text-lg font-semibold">LendLoop</span>
        <Authenticated><UserButton /></Authenticated>
      </header>
      <AuthLoading><p className="py-16 text-soft">Loading…</p></AuthLoading>
      <Unauthenticated>
        <section className="py-12 sm:py-16">
          <h1 className="max-w-xl text-4xl font-semibold leading-tight text-balance sm:text-5xl">Borrow what you need. Lend what you don’t.</h1>
          <p className="mb-6 mt-4 max-w-md text-soft">Tools from your neighbors, for as long as the job takes.</p>
          <SignInButton mode="modal"><button className="btn">Sign in to lend or borrow</button></SignInButton>
        </section>
        <h2 className="mb-3 text-xl font-semibold">Available now</h2>
        <PublicTools />
      </Unauthenticated>
      <Authenticated><Board /></Authenticated>
    </div>
  );
}
