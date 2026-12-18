import { apiBase } from "./config.js";

export class ApiError extends Error {
  constructor(status, write) {
    const uncertain = write && (!status || status >= 500 || status === 408);
    super(uncertain ? "Outcome unknown. Check records and activity before resubmitting." :
      ({
        400: "Check the submitted details.",
        401: "Please sign in again.",
        403: "You do not have permission for this action.",
        404: "The requested item was not found.",
        409: "The record or review changed. Refresh before continuing.",
        429: "Too many requests. Wait a moment before trying again."
      })[status] ?? "Could not load data. Please try again.");
    this.status = status;
    this.uncertain = uncertain;
  }
}

const outcomes = { unique: 201, duplicate: 409, invalid: 400, review: 200, review_exists: 409 };
const metrics = ["unique_records", "duplicates_blocked", "pending_reviews",
  "approved_reviews", "rejected_reviews", "invalid_records", "total_flagged"];

const recordFields = item => typeof item?.record_id==="string" && typeof item.name==="string" &&
  typeof item.email==="string";
const pending = item => recordFields(item) && item.record_id.startsWith("REVIEW#") &&
  item.status==="pending" && typeof item.matched_name==="string" && typeof item.matched_email==="string" &&
  typeof item.reason==="string" && Number.isFinite(item.similarity) && item.similarity>=0 && item.similarity<=100;

export function createApi(auth, send = fetch) {
  // A per-session brake on accidental repeats. AWS still enforces its own limits.
  let recent = [];
  async function request(path, valid, payload) {
    const write = payload !== undefined;
    const token = auth.accessToken();
    if (!token) throw new ApiError(401, write);
    const now=performance.now();
    recent=recent.filter(t=>now-t<60000);
    if(recent.length>=60 || recent.filter(t=>now-t<1000).length>=8)
      throw new ApiError(429,write);
    recent.push(now);
    try {
      const headers = { Authorization: "Bearer " + token };
      if (write) headers["Content-Type"] = "application/json";
      const response = await send(apiBase + path, {
        method: write ? "POST" : "GET", headers, body: JSON.stringify(payload),
        redirect: "error", credentials: "omit", cache: "no-store",
        signal: AbortSignal.timeout(30000)
      });
      const status = response.status;
      if (status === 401 && auth.accessToken() === token) auth.clear();
      if (!response.ok && !(write && path === "/records" && [400,409].includes(status))) {
        throw new ApiError(status, write);
      }
      const data = await response.json();
      if (valid(data, status)) return data;
      throw new ApiError(response.ok ? 0 : status, write);
    } catch (error) {
      if (error instanceof ApiError) throw error;
      throw new ApiError(0, write);
    }
  }
  return {
    health: () => request("/health", d => d.service === "CloudDedup" && !!d.status),
    stats: () => request("/stats", d => metrics.every(k => Number.isSafeInteger(d[k]) && d[k] >= 0)),
    records: () => request("/records", d => Array.isArray(d.records) &&
      d.records.every(r=>recordFields(r) && r.status==="verified")),
    reviews: () => request("/reviews", d => Array.isArray(d.reviews) && d.reviews.every(pending)),
    activity: () => request("/activity", d => Array.isArray(d.activity) &&
      d.activity.every(r=>typeof r?.action==="string" && typeof r.message==="string")),
    submit: ({ name, email }) => request("/records", (d,s) => outcomes[d.status] === s, { name, email }),
    resolve(record_id, decision) {
      if (!record_id?.startsWith("REVIEW#") || !["approve","reject"].includes(decision))
        throw new ApiError(400, true);
      return request("/reviews", d => d.status === (decision === "approve" ? "approved" : "rejected"), { review_id: record_id, decision });
    },
    bulk(records) {
      if (!Array.isArray(records) || !records.length || records.length > 50) throw new ApiError(400, true);
      return request("/bulk", d => d.processed === records.length && Array.isArray(d.results) &&
        d.results.length === records.length && d.results.every((r,i) =>
          r.row === i+1 && Number.isInteger(r.status_code) && outcomes[r.status] === r.status_code),
        { records: records.map(({name,email}) => ({name,email})) });
    }
  };
}
