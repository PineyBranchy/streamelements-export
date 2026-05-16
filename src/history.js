import { createWriteStream } from "node:fs";
import { createGzip } from "node:zlib";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";
import { log } from "./logger.js";

const ACTIVITY_TYPES = [
  "follow",
  "tip",
  "sponsor",
  "superchat",
  "host",
  "raid",
  "subscriber",
  "cheer",
  "redemption",
  "merch",
];

const MIN_WINDOW_MS = 60_000;
const DEFAULT_WINDOW_MS = 7 * 86_400_000;

export function parseSince(input, now = Date.now()) {
  if (!input) return new Date(now - 90 * 86_400_000);
  const m = String(input).match(/^(\d+)([dhm])$/i);
  if (m) {
    const n = parseInt(m[1], 10);
    const unit = m[2].toLowerCase();
    const ms = unit === "d" ? n * 86_400_000 : unit === "h" ? n * 3_600_000 : n * 60_000;
    return new Date(now - ms);
  }
  const parsed = Date.parse(input);
  if (Number.isFinite(parsed)) return new Date(parsed);
  throw new Error(`Invalid --since value: ${input}`);
}

export async function fetchTipsSince(client, channelId, sinceDate) {
  const limit = 100;
  let offset = 0;
  const all = [];
  let envelope = null;
  while (true) {
    const page = await client.get(`/tips/${channelId}`, {
      query: {
        limit,
        offset,
        after: sinceDate.toISOString(),
        sort: "-createdAt",
      },
    });
    envelope = page;
    const docs = page?.docs;
    if (!Array.isArray(docs)) {
      throw new Error(`tips: expected docs array, got ${typeof docs}`);
    }
    all.push(...docs);
    if (docs.length < limit) break;
    offset += docs.length;
  }
  return { ...envelope, docs: all };
}

export async function fetchActivities(client, channelId, sinceDate, untilDate) {
  const sinceMs = sinceDate.getTime();
  const untilMs = untilDate.getTime();
  const all = [];
  let cursor = sinceMs;

  while (cursor < untilMs) {
    let windowSize = Math.min(DEFAULT_WINDOW_MS, untilMs - cursor);
    while (true) {
      const after = cursor;
      const before = cursor + windowSize;
      const items = await client.get(`/activities/${channelId}`, {
        query: {
          after: new Date(after).toISOString(),
          before: new Date(before).toISOString(),
          limit: 500,
          types: ACTIVITY_TYPES,
        },
      });
      if (!Array.isArray(items)) {
        throw new Error(`activities: expected array, got ${typeof items}`);
      }
      if (items.length >= 500 && windowSize > MIN_WINDOW_MS) {
        const newSize = Math.max(MIN_WINDOW_MS, Math.floor(windowSize / 2));
        log.warn(
          `activities cap (500) hit in ${Math.round(windowSize / 1000)}s window; halving to ${Math.round(newSize / 1000)}s`,
        );
        windowSize = newSize;
        continue;
      }
      all.push(...items);
      cursor = before;
      break;
    }
  }
  return all;
}

export async function writeActivitiesGz(activities, filePath) {
  await pipeline(
    Readable.from([JSON.stringify(activities)]),
    createGzip(),
    createWriteStream(filePath),
  );
}
