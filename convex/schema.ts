import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export const category = v.union(
  v.literal("power tools"), v.literal("garden"), v.literal("kitchen"),
  v.literal("camping"), v.literal("cleaning"), v.literal("other"),
);
export const condition = v.union(v.literal("like new"), v.literal("good"), v.literal("worn"));
export const loanStatus = v.union(
  v.literal("pending"), v.literal("approved"), v.literal("declined"), v.literal("returned"),
);
export const eventKind = v.union(
  v.literal("loan.requested"), v.literal("loan.approved"), v.literal("loan.declined"),
  v.literal("loan.returned"), v.literal("reminder.overdue"),
);

export default defineSchema({
  // No email here: notifications are logged mocks, so there is no reason to keep it.
  users: defineTable({
    tokenIdentifier: v.string(),
    name: v.string(),
    role: v.union(v.literal("user"), v.literal("admin")),
    trustedLender: v.boolean(),
  }).index("by_token", ["tokenIdentifier"]),

  tools: defineTable({
    ownerId: v.id("users"),
    name: v.string(),
    category,
    condition,
    description: v.string(),
    removed: v.boolean(), // soft delete keeps loan history readable
  })
    .index("by_owner", ["ownerId", "removed"])
    .index("by_removed", ["removed"])
    .index("by_category", ["removed", "category"]),

  loans: defineTable({
    toolId: v.id("tools"),
    ownerId: v.id("users"),
    borrowerId: v.id("users"),
    startDate: v.string(), // YYYY-MM-DD, so string order is date order
    endDate: v.string(),
    status: loanStatus,
  })
    .index("by_tool", ["toolId", "status"])
    .index("by_owner", ["ownerId"])
    .index("by_borrower", ["borrowerId"])
    .index("by_status_end", ["status", "endDate"]),

  // One row per automation. `key` is the idempotency key.
  automationEvents: defineTable({
    key: v.string(),
    loanId: v.id("loans"),
    kind: eventKind,
    status: v.union(v.literal("pending"), v.literal("sent"), v.literal("failed")),
    attempts: v.number(),
    lastError: v.optional(v.string()),
    updatedAt: v.number(),
  })
    .index("by_key", ["key"])
    .index("by_loan", ["loanId"])
    .index("by_status", ["status"]),
});
