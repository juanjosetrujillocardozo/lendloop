import { httpRouter } from "convex/server";
import { internal } from "./_generated/api";
import { httpAction } from "./_generated/server";
import { verify } from "./lib/signing";

const http = httpRouter();

/** POST for both routes, so the signed body and the timestamp always travel together. */
function signed(path: string, run: (ctx: Parameters<Parameters<typeof httpAction>[0]>[0], body: string) => Promise<Response>) {
  http.route({
    path, method: "POST",
    handler: httpAction(async (ctx, request) => {
      const secret = process.env.AUTOMATION_SECRET;
      const body = await request.text();
      if (!secret || !(await verify(secret, request.headers, path, body))) return new Response("Unauthorized", { status: 401 });
      return await run(ctx, body);
    }),
  });
}

signed("/automation/overdue", async (ctx) => Response.json({ loans: await ctx.runQuery(internal.automation.overdue, {}) }));

signed("/automation/reminders", async (ctx, body) => {
  let data;
  try {
    data = JSON.parse(body);
  } catch {
    return new Response("Invalid JSON", { status: 400 });
  }
  const { loanId, key, status, error } = data ?? {};
  if (typeof loanId !== "string" || typeof key !== "string" || (status !== "sent" && status !== "failed") || (error !== undefined && typeof error !== "string")) {
    return new Response("Invalid reminder", { status: 400 });
  }
  const result = await ctx.runMutation(internal.automation.recordReminder, { loanId, key, status, error });
  return Response.json({ result }, { status: result === "unknown_loan" || result === "bad_key" ? 400 : 200 });
});

export default http;
