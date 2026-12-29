const encoder = new TextEncoder();
const MAX_AGE_MS = 5 * 60_000;

async function importKey(secret: string, usage: "sign" | "verify") {
  return await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [usage]);
}

/** What gets signed. The path is included so a signature cannot be reused on another route. */
const message = (timestamp: string, path: string, body: string) => encoder.encode(`${timestamp}.${path}.${body}`);

export async function sign(secret: string, timestamp: string, path: string, body: string) {
  const mac = await crypto.subtle.sign("HMAC", await importKey(secret, "sign"), message(timestamp, path, body));
  return Array.from(new Uint8Array(mac), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function verify(secret: string, headers: Headers, path: string, body: string) {
  const timestamp = headers.get("x-lendloop-timestamp") ?? "";
  const signature = headers.get("x-lendloop-signature") ?? "";
  if (!/^\d{13}$/.test(timestamp) || Math.abs(Date.now() - Number(timestamp)) > MAX_AGE_MS) return false;
  if (!/^[0-9a-f]{64}$/.test(signature)) return false;
  const bytes = Uint8Array.from(signature.match(/../g)!, (h) => parseInt(h, 16));
  // subtle.verify compares in constant time.
  return await crypto.subtle.verify("HMAC", await importKey(secret, "verify"), bytes, message(timestamp, path, body));
}
