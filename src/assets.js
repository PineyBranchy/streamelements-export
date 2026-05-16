import { request } from "undici";
import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { log } from "./logger.js";

const CDN_URL_RE = /https:\/\/cdn\.streamelements\.com\/[^\s"'<>)\\]+/g;

export function findCdnUrls(...objects) {
  const set = new Set();
  for (const obj of objects) {
    if (obj == null) continue;
    const str = typeof obj === "string" ? obj : JSON.stringify(obj);
    for (const m of str.matchAll(CDN_URL_RE)) {
      set.add(m[0]);
    }
  }
  return [...set];
}

function urlExt(url) {
  try {
    const pathname = new URL(url).pathname;
    const m = pathname.match(/\.([a-zA-Z0-9]+)$/);
    return m ? m[1].toLowerCase() : "bin";
  } catch {
    return "bin";
  }
}

async function downloadStream(url, tempPath) {
  const res = await request(url, { method: "GET" });
  if (res.statusCode >= 400) {
    await res.body.dump();
    const err = new Error(`HTTP ${res.statusCode} on GET ${url}`);
    err.status = res.statusCode;
    throw err;
  }
  const hash = createHash("sha256");
  const ws = createWriteStream(tempPath);
  let bytes = 0;
  try {
    for await (const chunk of res.body) {
      hash.update(chunk);
      bytes += chunk.length;
      if (!ws.write(chunk)) {
        await new Promise((resolve) => ws.once("drain", resolve));
      }
    }
    await new Promise((resolve, reject) =>
      ws.end((err) => (err ? reject(err) : resolve())),
    );
  } catch (err) {
    ws.destroy();
    throw err;
  }
  return { hex: hash.digest("hex"), bytes };
}

async function fileExists(p) {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

export async function downloadAssets({ urls, assetsDir, semaphore, safeCall }) {
  await fs.mkdir(assetsDir, { recursive: true });
  const index = {};
  let totalBytes = 0;
  let count = 0;

  const tasks = urls.map((url, i) => async () => {
    const ext = urlExt(url);
    const tempPath = path.join(assetsDir, `.tmp-${process.pid}-${i}`);

    const result = await safeCall(
      "asset.download",
      async () => {
        await semaphore.acquire();
        try {
          return await downloadStream(url, tempPath);
        } finally {
          semaphore.release();
        }
      },
      { url },
    );

    if (!result) {
      await fs.unlink(tempPath).catch(() => {});
      return;
    }

    const finalName = `${result.hex}.${ext}`;
    const finalPath = path.join(assetsDir, finalName);

    if (await fileExists(finalPath)) {
      await fs.unlink(tempPath).catch(() => {});
    } else {
      await fs.rename(tempPath, finalPath);
    }

    index[url] = finalName;
    totalBytes += result.bytes;
    count++;
  });

  await Promise.all(tasks.map((t) => t()));

  await fs.writeFile(
    path.join(assetsDir, "index.json"),
    JSON.stringify(index, null, 2) + "\n",
    "utf8",
  );

  return { count, totalBytes, attempted: urls.length };
}
