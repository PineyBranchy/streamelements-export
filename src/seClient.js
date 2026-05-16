import { request } from "undici";
import { log, maskJwt } from "./logger.js";

const BASE_URL = "https://api.streamelements.com/kappa/v2";

class Semaphore {
  constructor(max) {
    this.max = max;
    this.active = 0;
    this.queue = [];
  }
  async acquire() {
    if (this.active < this.max) {
      this.active++;
      return;
    }
    await new Promise((resolve) => this.queue.push(resolve));
    this.active++;
  }
  release() {
    this.active--;
    const next = this.queue.shift();
    if (next) next();
  }
}

const BACKOFF_MS = [250, 750, 2000, 5000];

function jitter(ms) {
  const delta = ms * 0.25;
  return ms + (Math.random() * 2 - 1) * delta;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseRetryAfter(headerValue) {
  if (!headerValue) return null;
  const num = Number(headerValue);
  if (Number.isFinite(num)) {
    return num > 1000 ? num : num * 1000;
  }
  const dateMs = Date.parse(headerValue);
  if (Number.isFinite(dateMs)) {
    const delta = dateMs - Date.now();
    return delta > 0 ? delta : 0;
  }
  return null;
}

export function makeClient({ jwt, concurrency = 3, baseUrl = BASE_URL } = {}) {
  if (!jwt) throw new Error("makeClient: jwt is required");
  const sem = new Semaphore(concurrency);
  const authHeader = `Bearer ${jwt}`;

  async function doRequest(method, path, { query, accept = "application/json" } = {}) {
    let url = baseUrl + path;
    if (query) {
      const qs = new URLSearchParams();
      for (const [k, v] of Object.entries(query)) {
        if (v === undefined || v === null) continue;
        if (Array.isArray(v)) {
          for (const item of v) qs.append(k, String(item));
        } else {
          qs.set(k, String(v));
        }
      }
      const s = qs.toString();
      if (s) url += "?" + s;
    }

    let lastErr;
    for (let attempt = 0; attempt <= BACKOFF_MS.length; attempt++) {
      await sem.acquire();
      try {
        log.debug(`${method} ${path}${attempt > 0 ? ` (retry ${attempt})` : ""}`);
        const res = await request(url, {
          method,
          headers: { authorization: authHeader, accept },
        });

        const status = res.statusCode;

        if (status === 429 || (status >= 500 && status < 600)) {
          const retryAfter = parseRetryAfter(res.headers["retry-after"]);
          const bodyText = await res.body.text().catch(() => "");
          lastErr = new Error(
            `HTTP ${status} on ${method} ${path}${bodyText ? ` — ${bodyText.slice(0, 200)}` : ""}`,
          );
          lastErr.status = status;
          lastErr.retryable = true;

          if (attempt >= BACKOFF_MS.length) break;
          const delay = retryAfter ?? jitter(BACKOFF_MS[attempt]);
          log.warn(`${status} on ${path}, retrying in ${Math.round(delay)}ms`);
          await sleep(delay);
          continue;
        }

        if (status >= 400) {
          const bodyText = await res.body.text().catch(() => "");
          const err = new Error(
            `HTTP ${status} on ${method} ${path}${bodyText ? ` — ${bodyText.slice(0, 200)}` : ""}`,
          );
          err.status = status;
          err.retryable = false;
          throw err;
        }

        if (accept === "application/json") return await res.body.json();
        return await res.body.arrayBuffer();
      } catch (err) {
        if (err.status && !err.retryable) throw err;
        lastErr = err;
        if (attempt >= BACKOFF_MS.length) break;
        const delay = jitter(BACKOFF_MS[attempt]);
        log.warn(`${maskJwt(err.message)}, retrying in ${Math.round(delay)}ms`);
        await sleep(delay);
      } finally {
        sem.release();
      }
    }
    throw lastErr ?? new Error(`Request failed: ${method} ${path}`);
  }

  return {
    get: (path, opts) => doRequest("GET", path, opts),
    semaphore: sem,
  };
}
