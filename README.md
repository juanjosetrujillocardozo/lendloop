# LendLoop

Borrow what you need. Lend what you don’t. A neighborhood tool-lending board with notifications and reminders handled by n8n.

Next.js (App Router) · Clerk · Convex · n8n · TypeScript. Built with an AI coding assistant, as the brief allows.

## Run it locally

You need Node 22 and Docker.

1. `npm install`
2. **Clerk:** create an app, then activate its Convex integration (or add a JWT template named `convex` with `"aud": "convex"`). Copy the keys to `.env.local`.
3. **Convex:** `npx convex dev`. Then, in another terminal:
   ```sh
   npx convex env set CLERK_JWT_ISSUER_DOMAIN https://<your-app>.clerk.accounts.dev
   npx convex env set AUTOMATION_SECRET "$(openssl rand -hex 32)"
   npx convex env set N8N_WEBHOOK_URL https://<public-address-of-n8n>/webhook/loan-events
   ```
4. **n8n:** `docker compose up -d`, open http://localhost:5678 and create the owner account. Then load the credential and the three workflows:
   ```sh
   AUTOMATION_SECRET=<same value> CONVEX_SITE_URL=https://<deployment>.convex.site ./n8n/setup.sh
   ```
   A Convex cloud deployment cannot reach `localhost`, so give n8n a public address with a tunnel, or use n8n Cloud.
5. `npm run dev`
6. **First admin:** sign in once, copy your id from the `users` table and run
   `npx convex run users:setRole '{"userId":"<id>","role":"admin"}'`

`npm test` runs the access, loan and automation tests. `npm run typecheck` and `npm run lint` check the code.

## Environment variables

| Name | Where | Purpose |
|---|---|---|
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY` | `.env.local` | Clerk |
| `NEXT_PUBLIC_CONVEX_URL`, `CONVEX_DEPLOYMENT` | `.env.local` | Written by `convex dev` |
| `CLERK_JWT_ISSUER_DOMAIN` | Convex | Whose sessions Convex accepts |
| `AUTOMATION_SECRET` | Convex and an n8n credential | Signs calls in both directions |
| `N8N_WEBHOOK_URL` | Convex | Where events go |

## Architecture

- **Request notification.** A loan change and its `automationEvents` row are written in one transaction, so neither exists without the other. A scheduled action signs the event and posts it to n8n. n8n checks the signature, sends the mock notification and returns a receipt with the event id. Without that receipt, even on a 200, the event is retried after 10 s, 40 s, 160 s and 640 s. After five attempts the event is marked failed and shown in the Admin tab.
- **Overdue reminders.** Every day at 9:00 n8n asks Convex for overdue loans, reminds each borrower and writes the result back. "Run now" starts it by hand.
- **Automation errors.** Both workflows report failed runs to a third one.
- **Activity.** Each loan shows its latest notices, for example “Reminder sent 2 days ago”.

## Security decisions

- **Roles are enforced in Convex**, in `convex/lib/access.ts`. The interface hides buttons only for convenience. Roles change through an internal function that no browser can call. Admins can remove listings, see every loan and mark lenders as trusted, but cannot edit a listing or answer for its owner.
- **Signatures.** HMAC-SHA256 over `timestamp.path.body`. The path stops a signature from being reused on another route, and calls older than five minutes are rejected.
- **Secrets** live in environment variables and in an n8n credential. The exported workflows only reference that credential by name.
- **Idempotency.** A reminder key is `loan + day`, and “sent” is final, so retries cannot create a second record. Event delivery is at least once; `eventId` is the key a real email or chat node should use to skip repeats.

## Data minimization

- Signed-out visitors get tool names and categories. The query does not return owners or ids.
- Convex stores a first name and Clerk's identifier. It does not store emails.
- n8n receives a first name, the tool name and the dates. No descriptions, and nothing about the other person.

## What I would change for production

- Real email, with the address looked up from Clerk at send time and repeats skipped by `eventId`.
- Separate secrets for each direction, with rotation, and constant-time comparison on the n8n side (Convex already does it).
- Dates in the neighborhood's time zone. Today they are UTC, so a loan can turn overdue a few hours early.
- Pagination beyond the first 200 rows, and rate limits on listings and requests.
- Alerts to a team channel when an event is marked failed, and n8n on Postgres with pruned execution data.
- Browser tests in CI and an audit log of admin actions.
