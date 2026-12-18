import { apiBase, domain } from "./src/config.js";

export const policy = [
  "default-src 'none'", "script-src 'self'", "style-src 'self'", "img-src 'self'",
  "font-src 'self'", "connect-src " + domain + " " + apiBase,
  "base-uri 'none'", "form-action 'none'", "object-src 'none'"
].join("; ");

export const headers = {
  "Content-Security-Policy": policy + "; frame-ancestors 'none'",
  "X-Frame-Options": "DENY",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=()",
  "Cache-Control": "no-store"
};
