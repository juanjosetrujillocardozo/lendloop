import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import { sign } from "../convex/lib/signing";
import schema from "../convex/schema";

const modules = import.meta.glob("../convex/**/*.*s");
const SECRET = "test-secret";
const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const drill = { name: "Drill", category: "power tools", condition: "good", description: "18V, two batteries" } as const;

async function setup() {
  const t = convexTest(schema, modules);
  const as = async (name: string) => {
    const user = t.withIdentity({ subject: name, issuer: "https://clerk.test", givenName: name });
    return Object.assign(user, { id: await user.mutation(api.users.ensure, {}) });
  };
  const [ana, ben, eve] = [await as("Ana"), await as("Ben"), await as("Eve")];
  return { t, ana, ben, eve, toolId: await ana.mutation(api.tools.create, drill) };
}
const post = async (t: Awaited<ReturnType<typeof setup>>["t"], path: string, body: string, o: { secret?: string; at?: number; signedPath?: string } = {}) => {
  const ts = String(o.at ?? Date.now());
  return await t.fetch(path, { method: "POST", body, headers: { "x-lendloop-timestamp": ts, "x-lendloop-signature": await sign(o.secret ?? SECRET, ts, o.signedPath ?? path, body) } });
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv("AUTOMATION_SECRET", SECRET);
  vi.stubEnv("N8N_WEBHOOK_URL", "https://n8n.test/webhook/loan-events");
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: { body: string }) => Response.json({ ok: true, eventId: JSON.parse(init.body).eventId })));
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("access", () => {
  test("signed out: only names and categories", async () => {
    const { t, toolId } = await setup();
    expect(await t.query(api.tools.listPublic, {})).toEqual([{ name: "Drill", category: "power tools" }]);
    await expect(t.query(api.tools.list, {})).rejects.toThrow("sign in");
    await expect(t.mutation(api.tools.create, drill)).rejects.toThrow("sign in");
    await expect(t.mutation(api.loans.request, { toolId, startDate: day(1), endDate: day(2) })).rejects.toThrow("sign in");
  });

  test("users cannot touch listings or requests of others", async () => {
    const { ana, ben, eve, toolId } = await setup();
    await expect(eve.mutation(api.tools.update, { toolId, ...drill, name: "Mine now" })).rejects.toThrow("not found");
    await expect(eve.mutation(api.tools.remove, { toolId })).rejects.toThrow("not found");
    const loanId = await ben.mutation(api.loans.request, { toolId, startDate: day(1), endDate: day(2) });
    for (const who of [eve, ben]) await expect(who.mutation(api.loans.decide, { loanId, approve: true })).rejects.toThrow("not found");
    await ana.mutation(api.loans.decide, { loanId, approve: true });
    for (const who of [eve, ben]) await expect(who.mutation(api.loans.markReturned, { loanId })).rejects.toThrow("not found");
    expect(await eve.query(api.loans.mine, {})).toEqual([]);
    expect(await eve.query(api.loans.incoming, {})).toEqual([]);
  });

  test("admin powers are closed to users and work for admins", async () => {
    const { t, ana, ben, eve, toolId } = await setup();
    for (const q of [api.loans.all, api.automation.failures]) await expect(eve.query(q, {})).rejects.toThrow("Only admins");
    await expect(eve.mutation(api.users.setTrustedLender, { userId: eve.id, trusted: true })).rejects.toThrow("Only admins");
    await t.mutation(internal.users.setRole, { userId: eve.id, role: "admin" });
    await eve.mutation(api.users.setTrustedLender, { userId: ana.id, trusted: true });
    expect((await ben.query(api.tools.list, {}))[0].trustedLender).toBe(true);
    await eve.mutation(api.tools.remove, { toolId });
    expect(await ben.query(api.tools.list, {})).toEqual([]);
    // Admins still cannot answer for the owner or rewrite a listing.
    await expect(eve.mutation(api.tools.update, { toolId, ...drill })).rejects.toThrow("not found");
  });
});

describe("loans", () => {
  test("same dates cannot be lent twice; free dates can", async () => {
    const { ana, ben, eve, toolId } = await setup();
    const a = await ben.mutation(api.loans.request, { toolId, startDate: day(2), endDate: day(5) });
    const b = await eve.mutation(api.loans.request, { toolId, startDate: day(5), endDate: day(8) });
    await ana.mutation(api.loans.decide, { loanId: a, approve: true });
    await expect(ana.mutation(api.loans.decide, { loanId: b, approve: true })).rejects.toThrow("already lent");
    await ana.mutation(api.loans.decide, { loanId: b, approve: false });
    await eve.mutation(api.loans.request, { toolId, startDate: day(6), endDate: day(8) });
    await expect(ana.mutation(api.tools.remove, { toolId })).rejects.toThrow("open loan");
  });

  test("rejects bad dates, own tools and repeated requests", async () => {
    const { ana, ben, toolId } = await setup();
    for (const [startDate, endDate] of [[day(-1), day(1)], [day(3), day(2)], ["2027-02-30", "2027-03-01"], [day(1), day(90)]]) {
      await expect(ben.mutation(api.loans.request, { toolId, startDate, endDate })).rejects.toThrow();
    }
    await expect(ana.mutation(api.loans.request, { toolId, startDate: day(1), endDate: day(2) })).rejects.toThrow("already yours");
    await ben.mutation(api.loans.request, { toolId, startDate: day(1), endDate: day(2) });
    await expect(ben.mutation(api.loans.request, { toolId, startDate: day(9), endDate: day(10) })).rejects.toThrow("already asked");
  });
});

describe("automation", () => {
  test("webhook is signed and carries only what the message needs", async () => {
    const { t, ben, toolId } = await setup();
    await ben.mutation(api.loans.request, { toolId, startDate: day(1), endDate: day(2) });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const [, init] = vi.mocked(fetch).mock.calls[0] as [string, RequestInit & { headers: Record<string, string>; body: string }];
    expect(Object.keys(JSON.parse(init.body)).sort()).toEqual(["endDate", "eventId", "recipientName", "startDate", "toolName", "type"]);
    expect(JSON.parse(init.body).recipientName).toBe("Ana");
    expect(init.headers["x-lendloop-signature"]).toBe(await sign(SECRET, init.headers["x-lendloop-timestamp"], "/loan-events", init.body));
    expect((await ben.query(api.loans.mine, {}))[0].activity).toMatchObject([{ kind: "loan.requested", status: "sent" }]);
  });

  test("retries five times, then shows the failure to admins", async () => {
    vi.mocked(fetch).mockImplementation(async () => new Response("down", { status: 503 }));
    const { t, ben, eve, toolId } = await setup();
    await t.mutation(internal.users.setRole, { userId: eve.id, role: "admin" });
    await ben.mutation(api.loans.request, { toolId, startDate: day(1), endDate: day(2) });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(fetch).toHaveBeenCalledTimes(5);
    expect(await eve.query(api.automation.failures, {})).toMatchObject([{ attempts: 5, lastError: "n8n answered 503" }]);
  });

  test("a 200 without a receipt is not a delivery", async () => {
    vi.mocked(fetch).mockImplementation(async () => new Response(""));
    const { t, ben, toolId } = await setup();
    await ben.mutation(api.loans.request, { toolId, startDate: day(1), endDate: day(2) });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect((await ben.query(api.loans.mine, {}))[0].activity).toMatchObject([{ status: "failed" }]);
  });

  test("rejects unsigned, forged, stale and re-routed calls", async () => {
    const { t } = await setup();
    const path = "/automation/overdue";
    expect((await t.fetch(path, { method: "POST", body: "{}" })).status).toBe(401);
    expect((await post(t, path, "{}", { secret: "other" })).status).toBe(401);
    expect((await post(t, path, "{}", { at: Date.now() - 6 * 60_000 })).status).toBe(401);
    expect((await post(t, path, "{}", { signedPath: "/automation/reminders" })).status).toBe(401);
    expect((await post(t, path, "{}")).status).toBe(200);
  });

  test("overdue loans get one reminder a day, however often n8n retries", async () => {
    const { t, ana, ben, toolId } = await setup();
    const loanId = await ben.mutation(api.loans.request, { toolId, startDate: day(0), endDate: day(1) });
    await ana.mutation(api.loans.decide, { loanId, approve: true });
    vi.setSystemTime(Date.now() + 3 * 86_400_000);
    const { loans } = await (await post(t, "/automation/overdue", "{}")).json();
    expect(loans).toMatchObject([{ loanId, recipientName: "Ben", toolName: "Drill" }]);
    const send = async (status: string) => (await (await post(t, "/automation/reminders", JSON.stringify({ loanId, key: loans[0].key, status }))).json()).result;
    expect([await send("failed"), await send("sent"), await send("sent"), await send("failed")]).toEqual(["recorded", "recorded", "duplicate", "duplicate"]);
    expect((await (await post(t, "/automation/overdue", "{}")).json()).loans).toEqual([]);
    const activity = (await ben.query(api.loans.mine, {}))[0].activity.filter((a: { kind: string }) => a.kind === "reminder.overdue");
    expect(activity).toHaveLength(1);
    expect((await post(t, "/automation/reminders", JSON.stringify({ loanId, key: "reminder.overdue:x:2027-01-01", status: "sent" }))).status).toBe(400);
  });
});
