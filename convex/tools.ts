import { ConvexError, v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { requireOwnTool, requireUser } from "./lib/access";
import { today } from "./lib/dates";
import { notify } from "./lib/notify";
import { category, condition } from "./schema";

const fields = { name: v.string(), category, condition, description: v.string() };

function clean(input: { name: string; description: string }) {
  const name = input.name.trim();
  const description = input.description.trim();
  if (name.length < 2 || name.length > 80) throw new ConvexError("The name needs 2 to 80 characters.");
  if (description.length > 500) throw new ConvexError("The description allows up to 500 characters.");
  return { name, description };
}

async function approvedLoans(ctx: QueryCtx | MutationCtx, tool: Doc<"tools">) {
  return await ctx.db.query("loans").withIndex("by_tool", (q) => q.eq("toolId", tool._id).eq("status", "approved")).collect();
}

/** The only query that works signed out. Returns name and category, nothing else. */
export const listPublic = query({
  args: {},
  handler: async (ctx) => {
    const tools = await ctx.db.query("tools").withIndex("by_removed", (q) => q.eq("removed", false)).order("desc").take(60);
    const free = await Promise.all(tools.map(async (t) => !(await approvedLoans(ctx, t)).some((l) => l.startDate <= today())));
    return tools.filter((_, i) => free[i]).map((t) => ({ name: t.name, category: t.category }));
  },
});

export const list = query({
  args: { category: v.optional(category) },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const tools = args.category
      ? await ctx.db.query("tools").withIndex("by_category", (q) => q.eq("removed", false).eq("category", args.category!)).order("desc").take(200)
      : await ctx.db.query("tools").withIndex("by_removed", (q) => q.eq("removed", false)).order("desc").take(200);
    return await Promise.all(tools.map(async (t) => {
      const owner = await ctx.db.get(t.ownerId);
      const loans = await approvedLoans(ctx, t);
      return {
        _id: t._id, name: t.name, category: t.category, condition: t.condition, description: t.description,
        ownerId: t.ownerId, ownerName: owner?.name ?? "Neighbor", trustedLender: owner?.trustedLender ?? false,
        mine: t.ownerId === user._id,
        available: !loans.some((l) => l.startDate <= today()),
        booked: loans.map((l) => ({ startDate: l.startDate, endDate: l.endDate })),
      };
    }));
  },
});

export const create = mutation({
  args: fields,
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    return await ctx.db.insert("tools", { ...args, ...clean(args), ownerId: user._id, removed: false });
  },
});

export const update = mutation({
  args: { toolId: v.id("tools"), ...fields },
  handler: async (ctx, { toolId, ...args }) => {
    await requireOwnTool(ctx, toolId);
    await ctx.db.patch(toolId, { ...args, ...clean(args) });
  },
});

/** Owners remove their own listings; admins can remove any. */
export const remove = mutation({
  args: { toolId: v.id("tools") },
  handler: async (ctx, { toolId }) => {
    const user = await requireUser(ctx);
    if (user.role !== "admin") await requireOwnTool(ctx, toolId);
    const tool = await ctx.db.get(toolId);
    if (!tool || tool.removed) throw new ConvexError("Tool not found.");
    if ((await approvedLoans(ctx, tool)).length) throw new ConvexError("This tool has an open loan. Mark it as returned first.");
    const pending = await ctx.db.query("loans").withIndex("by_tool", (q) => q.eq("toolId", toolId).eq("status", "pending")).collect();
    for (const loan of pending) {
      await ctx.db.patch(loan._id, { status: "declined" });
      await notify(ctx, loan._id, "loan.declined");
    }
    await ctx.db.patch(toolId, { removed: true });
  },
});
