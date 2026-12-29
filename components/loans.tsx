"use client";
import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import { useAction } from "./use-action";

export type Loan = FunctionReturnType<typeof api.loans.mine>[number];

const EVENT: Record<Loan["activity"][number]["kind"], string> = {
  "loan.requested": "Request notice", "loan.approved": "Approval notice", "loan.declined": "Decline notice",
  "loan.returned": "Return notice", "reminder.overdue": "Reminder",
};
const RESULT = { sent: "sent", pending: "on its way", failed: "not delivered" };

function ago(at: number) {
  const minutes = Math.round((Date.now() - at) / 60_000);
  const f = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  if (minutes < 60) return f.format(-minutes, "minute");
  if (minutes < 1440) return f.format(-Math.round(minutes / 60), "hour");
  return f.format(-Math.round(minutes / 1440), "day");
}

export function LoanCard({ loan, who, children }: { loan: Loan; who: string; children?: React.ReactNode }) {
  return (
    <li className="card">
      <div className="flex items-start justify-between gap-3">
        <h3 className="min-w-0 break-words font-semibold">{loan.toolName}</h3>
        <span className={`whitespace-nowrap text-sm ${loan.overdue ? "text-alert" : "text-soft"}`}>{loan.overdue ? "Overdue" : loan.status}</span>
      </div>
      <p className="text-sm text-soft">{who}. {loan.startDate} to {loan.endDate}</p>
      {children}
      {loan.activity.length > 0 && (
        <ul className="mt-3 border-t border-line pt-2 text-sm text-soft">
          {loan.activity.map((a, i) => <li key={i}>{EVENT[a.kind]} {RESULT[a.status]} {ago(a.at)}</li>)}
        </ul>
      )}
    </li>
  );
}

export function LoanList({ loans, empty, children }: { loans: Loan[] | undefined; empty: string; children: (l: Loan) => React.ReactNode }) {
  if (!loans) return <p className="text-soft">Loading…</p>;
  if (!loans.length) return <p className="card">{empty}</p>;
  return <ul className="grid gap-3 sm:grid-cols-2">{loans.map(children)}</ul>;
}

export function MyLoans() {
  return (
    <LoanList loans={useQuery(api.loans.mine)} empty="You have not asked for any tools yet.">
      {(l) => <LoanCard key={l._id} loan={l} who={`From ${l.ownerName}`} />}
    </LoanList>
  );
}

function Actions({ loan }: { loan: Loan }) {
  const decide = useMutation(api.loans.decide);
  const markReturned = useMutation(api.loans.markReturned);
  const { busy, error, run } = useAction();
  return (
    <div className="mt-3 flex flex-wrap gap-2">
      {loan.status === "pending" && <>
        <button className="btn" disabled={busy} onClick={() => run(() => decide({ loanId: loan._id, approve: true }))}>Approve</button>
        <button className="btn-quiet" disabled={busy} onClick={() => run(() => decide({ loanId: loan._id, approve: false }))}>Decline</button>
      </>}
      {loan.status === "approved" && <button className="btn" disabled={busy} onClick={() => run(() => markReturned({ loanId: loan._id }))}>Mark as returned</button>}
      {error && <p role="alert" className="w-full text-sm text-alert">{error}</p>}
    </div>
  );
}

export function IncomingLoans() {
  return (
    <LoanList loans={useQuery(api.loans.incoming)} empty="No one has asked for your tools yet.">
      {(l) => <LoanCard key={l._id} loan={l} who={`For ${l.borrowerName}`}><Actions loan={l} /></LoanCard>}
    </LoanList>
  );
}
