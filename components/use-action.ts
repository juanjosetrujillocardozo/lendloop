"use client";
import { ConvexError } from "convex/values";
import { useState } from "react";

/** Runs a mutation once at a time and keeps the message to show next to the button. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function run(work: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await work();
      return true;
    } catch (e) {
      setError(e instanceof ConvexError ? String(e.data) : "Something went wrong. Please try again.");
      return false;
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, run };
}
