import { log, maskJwt } from "./logger.js";

export function makeSafeCall(errors) {
  return async function safeCall(label, fn, context = undefined) {
    try {
      return await fn();
    } catch (err) {
      const entry = {
        label,
        status: err?.status ?? null,
        message: maskJwt(err?.message ?? String(err)),
        timestamp: new Date().toISOString(),
      };
      if (context) entry.context = context;
      errors.push(entry);
      log.warn(`${label} failed: ${entry.message}`);
      return null;
    }
  };
}
