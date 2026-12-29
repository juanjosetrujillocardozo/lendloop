import { clerkMiddleware } from "@clerk/nextjs/server";

// Access rules live in the Convex functions; this only makes the session available.
export default clerkMiddleware();

export const config = { matcher: ["/((?!_next|.*\\.(?:css|js|png|svg|ico|woff2?)$).*)"] };
