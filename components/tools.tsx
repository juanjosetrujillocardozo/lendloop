"use client";
import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useState } from "react";
import { api } from "@/convex/_generated/api";
import { useAction } from "./use-action";

type Tool = FunctionReturnType<typeof api.tools.list>[number];
const CATEGORIES = ["power tools", "garden", "kitchen", "camping", "cleaning", "other"] as const;
const CONDITIONS = ["like new", "good", "worn"] as const;

function Borrow({ tool }: { tool: Tool }) {
  const request = useMutation(api.loans.request);
  const { busy, error, run } = useAction();
  const [open, setOpen] = useState(false);
  const [sent, setSent] = useState(false);
  if (sent) return <p role="status" className="mt-3 text-sm text-leaf">Request sent to {tool.ownerName}.</p>;
  if (!open) return <button className="btn mt-3" onClick={() => setOpen(true)}>Request to borrow</button>;
  return (
    <form className="mt-3 grid grid-cols-2 gap-2" onSubmit={async (e) => {
      e.preventDefault();
      const f = new FormData(e.currentTarget);
      if (await run(() => request({ toolId: tool._id, startDate: String(f.get("start")), endDate: String(f.get("end")) }))) setSent(true);
    }}>
      <label className="min-w-0 text-sm">From<input required type="date" name="start" className="field" /></label>
      <label className="min-w-0 text-sm">Until<input required type="date" name="end" className="field" /></label>
      {error && <p role="alert" className="col-span-2 text-sm text-alert">{error}</p>}
      <button className="btn" disabled={busy}>Send request</button>
      <button type="button" className="btn-quiet" onClick={() => setOpen(false)}>Cancel</button>
    </form>
  );
}

export function ToolList() {
  const [category, setCategory] = useState<(typeof CATEGORIES)[number] | "">("");
  const tools = useQuery(api.tools.list, category ? { category } : {});
  return (
    <>
      <label className="mb-4 flex max-w-xs items-center gap-2 text-sm">Category
        <select className="field" value={category} onChange={(e) => setCategory(e.target.value as typeof category)}>
          <option value="">All</option>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}
        </select>
      </label>
      {!tools ? <p className="text-soft">Loading tools…</p> : !tools.length ? <p className="card">Nothing here yet.</p> : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {tools.map((t) => (
            <li key={t._id} className="card">
              <div className="flex items-start justify-between gap-3">
                <h3 className="min-w-0 break-words font-semibold">{t.name}</h3>
                <span className={t.available ? "text-sm text-leaf" : "text-sm text-alert"}>{t.available ? "Available" : "Lent out"}</span>
              </div>
              <p className="text-sm text-soft">{t.category}, {t.condition}. {t.mine ? "Yours" : `From ${t.ownerName}`} {t.trustedLender && <span className="tag">Trusted Lender</span>}</p>
              {t.description && <p className="mt-2 break-words text-sm">{t.description}</p>}
              {t.booked.length > 0 && <p className="mt-2 text-sm text-soft">Booked: {t.booked.map((b) => `${b.startDate} to ${b.endDate}`).join(", ")}</p>}
              {!t.mine && <Borrow tool={t} />}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function ToolForm({ tool, onDone }: { tool?: Tool; onDone?: () => void }) {
  const create = useMutation(api.tools.create);
  const update = useMutation(api.tools.update);
  const { busy, error, run } = useAction();
  return (
    <form className="grid gap-3 sm:grid-cols-2" onSubmit={async (e) => {
      e.preventDefault();
      const form = e.currentTarget;
      const f = new FormData(form);
      const data = {
        name: String(f.get("name")), description: String(f.get("description")),
        category: f.get("category") as Tool["category"], condition: f.get("condition") as Tool["condition"],
      };
      if (await run(() => (tool ? update({ toolId: tool._id, ...data }) : create(data)))) { form.reset(); onDone?.(); }
    }}>
      <label className="text-sm sm:col-span-2">Name<input required minLength={2} maxLength={80} name="name" defaultValue={tool?.name} className="field" /></label>
      <label className="text-sm">Category<select name="category" defaultValue={tool?.category} className="field">{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select></label>
      <label className="text-sm">Condition<select name="condition" defaultValue={tool?.condition ?? "good"} className="field">{CONDITIONS.map((c) => <option key={c}>{c}</option>)}</select></label>
      <label className="text-sm sm:col-span-2">Description<textarea maxLength={500} name="description" rows={2} defaultValue={tool?.description} className="field" /></label>
      {error && <p role="alert" className="text-sm text-alert sm:col-span-2">{error}</p>}
      <div className="flex gap-2 sm:col-span-2">
        <button className="btn" disabled={busy}>{tool ? "Save changes" : "List this tool"}</button>
        {tool && <button type="button" className="btn-quiet" onClick={onDone}>Cancel</button>}
      </div>
    </form>
  );
}

export function RemoveTool({ tool }: { tool: Pick<Tool, "_id" | "name"> }) {
  const remove = useMutation(api.tools.remove);
  const { busy, error, run } = useAction();
  return (
    <>
      <button className="btn-quiet" disabled={busy} onClick={() => { if (confirm(`Remove “${tool.name}”?`)) void run(() => remove({ toolId: tool._id })); }}>Remove</button>
      {error && <p role="alert" className="text-sm text-alert">{error}</p>}
    </>
  );
}

export function MyListings() {
  const tools = useQuery(api.tools.list, {})?.filter((t) => t.mine);
  const [editing, setEditing] = useState("");
  return (
    <div className="grid gap-6">
      <section className="card"><h2 className="mb-3 font-semibold">Lend a tool</h2><ToolForm /></section>
      {!tools ? <p className="text-soft">Loading…</p> : !tools.length ? <p className="text-soft">You have not listed any tools.</p> : (
        <ul className="grid gap-3">
          {tools.map((t) => (
            <li key={t._id} className="card">
              {editing === t._id ? <ToolForm tool={t} onDone={() => setEditing("")} /> : (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0"><h3 className="break-words font-semibold">{t.name}</h3><p className="text-sm text-soft">{t.category}, {t.condition}. {t.available ? "Available" : "Lent out"}</p></div>
                  <div className="flex flex-wrap items-center gap-2"><button className="btn-quiet" onClick={() => setEditing(t._id)}>Edit</button><RemoveTool tool={t} /></div>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
