"use client";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { LoanCard, LoanList } from "./loans";
import { RemoveTool } from "./tools";
import { useAction } from "./use-action";

export function AdminPanel() {
  const tools = useQuery(api.tools.list, {});
  const loans = useQuery(api.loans.all);
  const failures = useQuery(api.automation.failures);
  const setTrusted = useMutation(api.users.setTrustedLender);
  const { busy, error, run } = useAction();
  const owners = [...new Map(tools?.map((t) => [t.ownerId, t])).values()];
  return (
    <div className="grid gap-8">
      {failures && failures.length > 0 && (
        <section><h2 className="mb-3 font-semibold text-alert">Notices not delivered</h2>
          <ul className="card grid gap-1 text-sm">{failures.map((f) => <li key={f._id}>{f.kind}, {f.attempts} attempts: {f.lastError}</li>)}</ul>
        </section>
      )}
      <section><h2 className="mb-3 font-semibold">Lenders</h2>
        {error && <p role="alert" className="mb-2 text-sm text-alert">{error}</p>}
        <ul className="grid gap-3 sm:grid-cols-2">{owners.map((o) => (
          <li key={o.ownerId} className="card flex flex-wrap items-center justify-between gap-2">
            <span className="min-w-0 break-words">{o.ownerName} {o.trustedLender && <span className="tag">Trusted Lender</span>}</span>
            <button className="btn-quiet" disabled={busy} onClick={() => run(() => setTrusted({ userId: o.ownerId, trusted: !o.trustedLender }))}>{o.trustedLender ? "Remove badge" : "Mark as trusted"}</button>
          </li>))}</ul>
      </section>
      <section><h2 className="mb-3 font-semibold">Listings</h2>
        <ul className="grid gap-3 sm:grid-cols-2">{tools?.map((t) => (
          <li key={t._id} className="card flex flex-wrap items-center justify-between gap-2"><span className="min-w-0 break-words">{t.name}, {t.ownerName}</span><RemoveTool tool={t} /></li>))}</ul>
      </section>
      <section><h2 className="mb-3 font-semibold">All loans</h2>
        <LoanList loans={loans} empty="No loans yet.">{(l) => <LoanCard key={l._id} loan={l} who={`${l.ownerName} to ${l.borrowerName}`} />}</LoanList>
      </section>
    </div>
  );
}
