"use client";
import { useMutation, useQuery } from "convex/react";
import { useEffect, useState } from "react";
import { api } from "@/convex/_generated/api";
import { AdminPanel } from "./admin";
import { IncomingLoans, MyLoans } from "./loans";
import { MyListings, ToolList } from "./tools";

const TABS = ["Tools", "My listings", "My requests", "Incoming requests"] as const;

export function Board() {
  const ensure = useMutation(api.users.ensure);
  const me = useQuery(api.users.me);
  const [tab, setTab] = useState<string>("Tools");
  const [failed, setFailed] = useState(false);
  useEffect(() => { ensure().catch(() => setFailed(true)); }, [ensure]);

  if (failed) return <p role="alert" className="py-10 text-alert">We could not open your account. Reload the page to try again.</p>;
  if (!me) return <p className="py-10 text-soft">Loading…</p>;
  const tabs = me.role === "admin" ? [...TABS, "Admin"] : TABS;
  return (
    <>
      <nav aria-label="Sections" className="mb-6 flex gap-1 overflow-x-auto border-b border-line">
        {tabs.map((t) => (
          <button key={t} onClick={() => setTab(t)} aria-current={t === tab ? "page" : undefined}
            className={`min-h-11 whitespace-nowrap border-b-2 px-3 text-sm font-medium ${t === tab ? "border-leaf text-leaf" : "border-transparent text-soft hover:text-ink"}`}>
            {t}
          </button>
        ))}
      </nav>
      <main>
        {tab === "Tools" && <ToolList />}
        {tab === "My listings" && <MyListings />}
        {tab === "My requests" && <MyLoans />}
        {tab === "Incoming requests" && <IncomingLoans />}
        {tab === "Admin" && me.role === "admin" && <AdminPanel />}
      </main>
    </>
  );
}
