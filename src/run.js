import path from "node:path";
import fs from "node:fs/promises";
import { createWriteStream } from "node:fs";
import archiver from "archiver";
import { makeClient } from "./seClient.js";
import { log } from "./logger.js";
import { makeSafeCall } from "./safeCall.js";
import * as ep from "./endpoints.js";
import { fetchAllOverlays } from "./overlays.js";
import { findCdnUrls, downloadAssets } from "./assets.js";
import {
  parseSince,
  fetchTipsSince,
  fetchActivities,
  writeActivitiesGz,
} from "./history.js";

function todayUTC() {
  const d = new Date();
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}

async function ensureBundleDir(outDir, slug) {
  const base = path.join(outDir, `${slug}-${todayUTC()}`);
  let candidate = base;
  let n = 2;
  while (true) {
    try {
      await fs.mkdir(candidate, { recursive: false });
      return candidate;
    } catch (err) {
      if (err.code !== "EEXIST") throw err;
      candidate = `${base}-${n++}`;
    }
  }
}

async function writeJson(filePath, data) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, JSON.stringify(data, null, 2) + "\n", "utf8");
}

function arrayLen(x) {
  return Array.isArray(x) ? x.length : 0;
}

function zipDirectory(srcDir, zipPath) {
  return new Promise((resolve, reject) => {
    const output = createWriteStream(zipPath);
    const archive = archiver("zip", { zlib: { level: 6 } });
    output.on("close", () => resolve(archive.pointer()));
    output.on("error", reject);
    archive.on("error", reject);
    archive.on("warning", (err) => {
      if (err.code === "ENOENT") log.warn(err.message);
      else reject(err);
    });
    archive.pipe(output);
    archive.directory(srcDir, false);
    archive.finalize();
  });
}

export async function run({ jwt, includeHistory, since, outDir, concurrency }) {
  await fs.mkdir(outDir, { recursive: true });
  const client = makeClient({ jwt, concurrency });

  log.info("Fetching /channels/me");
  const channel = await ep.fetchChannel(client);
  const channelId = channel?._id;
  if (!channelId) throw new Error("/channels/me returned no _id");
  const slug = channel.username || channel.alias || channelId;

  const bundleDir = await ensureBundleDir(outDir, slug);
  log.info(`Bundle dir: ${bundleDir}`);

  const errors = [];
  const safeCall = makeSafeCall(errors);

  const configDir = path.join(bundleDir, "config");
  await writeJson(path.join(configDir, "channel.json"), channel);

  log.info("Fetching config endpoints + overlay details");
  const [
    commandsCustom,
    commandsDefault,
    timers,
    modules,
    spamFilters,
    quotes,
    bot,
    counters,
    loyalty,
    tipping,
    storeItems,
    pointsTop,
    pointsAlltime,
    uploadsInv,
    overlayResult,
  ] = await Promise.all([
    safeCall("commands.custom", () => ep.fetchCommandsCustom(client, channelId)),
    safeCall("commands.default", () => ep.fetchCommandsDefault(client, channelId)),
    safeCall("timers", () => ep.fetchTimers(client, channelId)),
    safeCall("modules", () => ep.fetchModules(client, channelId)),
    safeCall("spam-filters", () => ep.fetchSpamFilters(client, channelId)),
    safeCall("quotes", () => ep.fetchQuotes(client, channelId)),
    safeCall("bot", () => ep.fetchBot(client, channelId)),
    safeCall("counters", () => ep.fetchCounters(client, channelId)),
    safeCall("loyalty.settings", () => ep.fetchLoyaltySettings(client, channelId)),
    safeCall("tipping", () => ep.fetchTipping(client, channelId)),
    safeCall("store.items", () => ep.fetchStoreItems(client, channelId)),
    safeCall("points.top", () => ep.fetchPointsTop(client, channelId)),
    safeCall("points.alltime", () => ep.fetchPointsAlltime(client, channelId)),
    safeCall("uploads.inventory", () => ep.fetchUploadsInventory(client, channelId)),
    fetchAllOverlays(client, channelId, safeCall),
  ]);

  const writes = [];
  const W = (file, data) => {
    if (data != null) writes.push(writeJson(path.join(configDir, file), data));
  };

  W("commands-custom.json", commandsCustom);
  W("commands-default.json", commandsDefault);
  W("timers.json", timers);
  W("modules.json", modules);
  W("spam-filters.json", spamFilters);
  W("quotes.json", quotes);
  W("bot.json", bot);
  W("counters.json", counters);
  W("loyalty.json", loyalty);
  W("tipping.json", tipping);
  W("store-items.json", storeItems);
  W("uploads-inventory.json", uploadsInv);

  if (overlayResult.list != null) {
    writes.push(writeJson(path.join(configDir, "overlays-index.json"), overlayResult.list));
  }
  for (const { id, detail } of overlayResult.details) {
    writes.push(writeJson(path.join(configDir, "overlays", `${id}.json`), detail));
  }

  if (pointsTop != null) {
    writes.push(writeJson(path.join(bundleDir, "loyalty", "leaderboard-current.json"), pointsTop));
  }
  if (pointsAlltime != null) {
    writes.push(writeJson(path.join(bundleDir, "loyalty", "leaderboard-alltime.json"), pointsAlltime));
  }

  await Promise.all(writes);

  log.info("Scanning fetched config for CDN asset URLs");
  const overlayDetails = overlayResult.details.map((d) => d.detail);
  const urls = findCdnUrls(
    channel,
    commandsCustom,
    commandsDefault,
    timers,
    modules,
    spamFilters,
    quotes,
    bot,
    counters,
    loyalty,
    tipping,
    storeItems,
    pointsTop,
    pointsAlltime,
    uploadsInv,
    overlayResult.list,
    ...overlayDetails,
  );
  log.info(`Found ${urls.length} unique CDN URL(s); downloading`);

  const assetsResult = await downloadAssets({
    urls,
    assetsDir: path.join(bundleDir, "assets"),
    semaphore: client.semaphore,
    safeCall,
  });
  log.info(
    `Downloaded ${assetsResult.count}/${assetsResult.attempted} assets, ${assetsResult.totalBytes} bytes`,
  );

  let historyWindow = null;
  let tipsResult = null;
  let activitiesResult = null;
  if (includeHistory) {
    const sinceDate = parseSince(since);
    const untilDate = new Date();
    historyWindow = {
      since: sinceDate.toISOString(),
      until: untilDate.toISOString(),
    };
    log.info(
      `Fetching history from ${historyWindow.since} to ${historyWindow.until}`,
    );

    tipsResult = await safeCall("history.tips", () =>
      fetchTipsSince(client, channelId, sinceDate),
    );
    if (tipsResult) {
      await writeJson(
        path.join(bundleDir, "history", "tips.json"),
        tipsResult,
      );
      log.info(`Tips: ${arrayLen(tipsResult.docs)} record(s)`);
    }

    activitiesResult = await safeCall("history.activities", () =>
      fetchActivities(client, channelId, sinceDate, untilDate),
    );
    if (activitiesResult) {
      await fs.mkdir(path.join(bundleDir, "history"), { recursive: true });
      await writeActivitiesGz(
        activitiesResult,
        path.join(bundleDir, "history", "activities.json.gz"),
      );
      log.info(`Activities: ${activitiesResult.length} record(s) (gzipped)`);
    }
  }

  const counts = {
    commandsCustom: arrayLen(commandsCustom),
    commandsDefault: arrayLen(commandsDefault),
    timers: arrayLen(timers),
    overlays: overlayResult.details.length,
    quotes: arrayLen(quotes?.quotes),
    counters: arrayLen(counters),
    storeItems: arrayLen(storeItems),
    uploadsInventory: arrayLen(uploadsInv?.uploads),
    leaderboardCurrentRows: arrayLen(pointsTop?.users),
    leaderboardAlltimeRows: arrayLen(pointsAlltime?.users),
    assets: assetsResult.count,
    assetsAttempted: assetsResult.attempted,
    assetsTotalBytes: assetsResult.totalBytes,
    tips: arrayLen(tipsResult?.docs),
    activities: arrayLen(activitiesResult),
  };

  const manifest = {
    exporterVersion: "0.1.0",
    exportedAt: new Date().toISOString(),
    channel: {
      id: channelId,
      username: channel.username ?? null,
      displayName: channel.displayName ?? null,
      alias: channel.alias ?? null,
      provider: channel.provider ?? null,
      providerId: channel.providerId ?? null,
    },
    categories: {
      config: true,
      loyaltyLeaderboard: pointsTop != null || pointsAlltime != null,
      history: Boolean(includeHistory),
      assets: assetsResult.count > 0,
    },
    historyWindow,
    counts,
    errors,
  };

  await writeJson(path.join(bundleDir, "manifest.json"), manifest);

  const zipPath = bundleDir + ".zip";
  log.info(`Zipping bundle → ${zipPath}`);
  const zipBytes = await zipDirectory(bundleDir, zipPath);
  log.info(`Zip complete: ${zipBytes} bytes`);

  log.info(`Done. ${errors.length} error(s) logged in manifest.`);

  return {
    bundleDir,
    zipPath,
    zipBytes,
    channelId,
    slug,
    errorCount: errors.length,
    counts,
  };
}
