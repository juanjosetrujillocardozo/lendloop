import { ConvexError } from "convex/values";

export const today = () => new Date().toISOString().slice(0, 10);

export function checkRange(startDate: string, endDate: string) {
  for (const d of [startDate, endDate]) {
    const parsed = new Date(`${d}T00:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== d) throw new ConvexError("Use valid dates.");
  }
  if (startDate < today()) throw new ConvexError("The start date is in the past.");
  if (endDate < startDate) throw new ConvexError("The end date is before the start date.");
  if (Date.parse(endDate) - Date.parse(startDate) > 60 * 86_400_000) throw new ConvexError("Loans can last up to 60 days.");
}
