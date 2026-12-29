import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction, internalMutation, internalQuery, query } from "./_generated/server";
import { requireAdmin } from "./lib/access";
import { today } from "./lib/dates";
import { sign } from "./lib/signing";

const MAX_ATTEMPTS = 5;

/** Only what the message needs. No emails, no descriptions, no internal user ids. */
export const payload = internalQuery({
  args: { eventId: v.id("automationEvents") },
  handler: async (ctx, { eventId }) => {
    const event = await ctx.db.get(eventId);
    if (!event || event.status === "sent") return null;
    const loan = await ctx.db.get(event.loanId);
    if (!loan) return null;
    const toOwner = event.kind === "loan.requested";
    const [tool, recipient] = await Promise.all([ctx.db.get(loan.toolId), ctx.db.get(toOwner ? loan.ownerId : loan.borrowerId)]);
    return {
      eventId: event.key, type: event.kind, recipientName: recipient?.name ?? "Neighbor",
      toolName: tool?.name ?? "a tool", startDate: loan.startDate, endDate: loan.endDate,
    };
  },
});

export const deliver = internalAction({
  args: { eventId: v.id("automationEvents") },
  handler: async (ctx, { eventId }) => {
    const data = await ctx.runQuery(internal.automation.payload, { eventId });
    if (!data) return;
    let error: string | undefined;
    try {
      const url = process.env.N8N_WEBHOOK_URL;
      const secret = process.env.AUTOMATION_SECRET;
      if (!url || !secret) throw new Error("N8N_WEBHOOK_URL or AUTOMATION_SECRET is not set");
      const body = JSON.stringify(data);
      const timestamp = String(Date.now());
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-lendloop-timestamp": timestamp,
          "x-lendloop-signature": await sign(secret, timestamp, "/loan-events", body),
        },
        body,
        signal: AbortSignal.timeout(10_000),
      });
      // n8n can answer 200 even when a run breaks, so only an explicit receipt counts.
      const receipt = res.ok ? await res.json().catch(() => null) : null;
      if (!res.ok) error = `n8n answered ${res.status}`;
      else if (receipt?.ok !== true || receipt.eventId !== data.eventId) error = "n8n did not confirm the event";
    } catch (e) {
      error = e instanceof Error ? e.message : "Unknown error";
    }
    await ctx.runMutation(internal.automation.recordDelivery, { eventId, error });
  },
});

export const recordDelivery = internalMutation({
  args: { eventId: v.id("automationEvents"), error: v.optional(v.string()) },
  handler: async (ctx, { eventId, error }) => {
    const event = await ctx.db.get(eventId);
    if (!event || event.status === "sent") return;
    const attempts = event.attempts + 1;
    const status = !error ? "sent" : attempts >= MAX_ATTEMPTS ? "failed" : "pending";
    await ctx.db.patch(eventId, { status, attempts, lastError: error?.slice(0, 200), updatedAt: Date.now() });
    // 10 s, 40 s, 160 s, 640 s
    if (status === "pending") await ctx.scheduler.runAfter(10_000 * 4 ** (attempts - 1), internal.automation.deliver, { eventId });
  },
});

/** Overdue loans that have not had a reminder today. */
export const overdue = internalQuery({
  args: {},
  handler: async (ctx) => {
    const day = today();
    const loans = await ctx.db.query("loans").withIndex("by_status_end", (q) => q.eq("status", "approved").lt("endDate", day)).take(200);
    const rows = await Promise.all(loans.map(async (loan) => {
      const key = `reminder.overdue:${loan._id}:${day}`;
      const done = await ctx.db.query("automationEvents").withIndex("by_key", (q) => q.eq("key", key)).unique();
      if (done?.status === "sent") return null;
      const [tool, borrower] = await Promise.all([ctx.db.get(loan.toolId), ctx.db.get(loan.borrowerId)]);
      return { loanId: loan._id, key, recipientName: borrower?.name ?? "Neighbor", toolName: tool?.name ?? "a tool", dueDate: loan.endDate };
    }));
    return rows.filter((r) => r !== null);
  },
});

/** Safe to call any number of times: one row per loan and day, and "sent" is final. */
export const recordReminder = internalMutation({
  args: { loanId: v.string(), key: v.string(), status: v.union(v.literal("sent"), v.literal("failed")), error: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const loanId = ctx.db.normalizeId("loans", args.loanId);
    if (!loanId || !(await ctx.db.get(loanId))) return "unknown_loan" as const;
    if (!new RegExp(`^reminder\\.overdue:${loanId}:\\d{4}-\\d{2}-\\d{2}$`).test(args.key)) return "bad_key" as const;
    const existing = await ctx.db.query("automationEvents").withIndex("by_key", (q) => q.eq("key", args.key)).unique();
    if (existing?.status === "sent") return "duplicate" as const;
    const row = { status: args.status, attempts: (existing?.attempts ?? 0) + 1, lastError: args.error?.slice(0, 200), updatedAt: Date.now() };
    if (existing) await ctx.db.patch(existing._id, row);
    else await ctx.db.insert("automationEvents", { key: args.key, loanId, kind: "reminder.overdue", ...row });
    return "recorded" as const;
  },
});

export const failures = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const rows = await ctx.db.query("automationEvents").withIndex("by_status", (q) => q.eq("status", "failed")).order("desc").take(50);
    return rows.map((e) => ({ _id: e._id, kind: e.kind, attempts: e.attempts, lastError: e.lastError ?? "", at: e.updatedAt }));
  },
});
