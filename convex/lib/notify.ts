import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";

type LoanKind = "loan.requested" | "loan.approved" | "loan.declined" | "loan.returned";

/** Same transaction as the change itself: no change without its event, no event without its change. */
export async function notify(ctx: MutationCtx, loanId: Id<"loans">, kind: LoanKind) {
  const eventId = await ctx.db.insert("automationEvents", {
    key: `${kind}:${loanId}`, loanId, kind, status: "pending", attempts: 0, updatedAt: Date.now(),
  });
  await ctx.scheduler.runAfter(0, internal.automation.deliver, { eventId });
}
