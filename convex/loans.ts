import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { requireAdmin, requireUser } from "./lib/access";
import { checkRange, today } from "./lib/dates";
import { notify } from "./lib/notify";

async function overlaps(ctx: MutationCtx, toolId: Id<"tools">, startDate: string, endDate: string) {
  const open = await ctx.db.query("loans").withIndex("by_tool", (q) => q.eq("toolId", toolId).eq("status", "approved")).collect();
  // An overdue tool is still out, so it blocks every date until it is returned.
  return open.some((l) => l.endDate < today() || (l.startDate <= endDate && startDate <= l.endDate));
}

async function ownRequest(ctx: MutationCtx, loanId: Id<"loans">, status: Doc<"loans">["status"]) {
  const user = await requireUser(ctx);
  const loan = await ctx.db.get(loanId);
  if (!loan || loan.ownerId !== user._id) throw new ConvexError("Request not found.");
  if (loan.status !== status) throw new ConvexError(`This request is already ${loan.status}.`);
  return loan;
}

export const request = mutation({
  args: { toolId: v.id("tools"), startDate: v.string(), endDate: v.string() },
  handler: async (ctx, { toolId, startDate, endDate }) => {
    const user = await requireUser(ctx);
    checkRange(startDate, endDate);
    const tool = await ctx.db.get(toolId);
    if (!tool || tool.removed) throw new ConvexError("Tool not found.");
    if (tool.ownerId === user._id) throw new ConvexError("This tool is already yours.");
    if (await overlaps(ctx, toolId, startDate, endDate)) throw new ConvexError("Someone else has it on those dates.");
    const pending = await ctx.db.query("loans").withIndex("by_tool", (q) => q.eq("toolId", toolId).eq("status", "pending")).collect();
    if (pending.some((l) => l.borrowerId === user._id)) throw new ConvexError("You already asked for this tool.");
    const loanId = await ctx.db.insert("loans", { toolId, ownerId: tool.ownerId, borrowerId: user._id, startDate, endDate, status: "pending" });
    await notify(ctx, loanId, "loan.requested");
    return loanId;
  },
});

export const decide = mutation({
  args: { loanId: v.id("loans"), approve: v.boolean() },
  handler: async (ctx, { loanId, approve }) => {
    const loan = await ownRequest(ctx, loanId, "pending");
    if (approve && loan.endDate < today()) throw new ConvexError("Those dates have passed.");
    if (approve && (await overlaps(ctx, loan.toolId, loan.startDate, loan.endDate))) throw new ConvexError("You already lent it on those dates.");
    await ctx.db.patch(loanId, { status: approve ? "approved" : "declined" });
    await notify(ctx, loanId, approve ? "loan.approved" : "loan.declined");
  },
});

export const markReturned = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => {
    await ownRequest(ctx, loanId, "approved");
    await ctx.db.patch(loanId, { status: "returned" });
    await notify(ctx, loanId, "loan.returned");
  },
});

async function view(ctx: QueryCtx, loan: Doc<"loans">) {
  const [tool, owner, borrower, events] = await Promise.all([
    ctx.db.get(loan.toolId), ctx.db.get(loan.ownerId), ctx.db.get(loan.borrowerId),
    ctx.db.query("automationEvents").withIndex("by_loan", (q) => q.eq("loanId", loan._id)).order("desc").take(5),
  ]);
  return {
    _id: loan._id, startDate: loan.startDate, endDate: loan.endDate, status: loan.status,
    overdue: loan.status === "approved" && loan.endDate < today(),
    toolName: tool?.name ?? "Removed tool", ownerId: loan.ownerId,
    ownerName: owner?.name ?? "Neighbor", ownerTrusted: owner?.trustedLender ?? false,
    borrowerName: borrower?.name ?? "Neighbor",
    activity: events.map((e) => ({ kind: e.kind, status: e.status, at: e.updatedAt })),
  };
}

export const mine = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    const rows = await ctx.db.query("loans").withIndex("by_borrower", (q) => q.eq("borrowerId", user._id)).order("desc").take(100);
    return await Promise.all(rows.map((l) => view(ctx, l)));
  },
});

export const incoming = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    const rows = await ctx.db.query("loans").withIndex("by_owner", (q) => q.eq("ownerId", user._id)).order("desc").take(100);
    return await Promise.all(rows.map((l) => view(ctx, l)));
  },
});

export const all = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const rows = await ctx.db.query("loans").order("desc").take(200);
    return await Promise.all(rows.map((l) => view(ctx, l)));
  },
});
