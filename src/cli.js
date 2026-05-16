#!/usr/bin/env node
import { Command } from "commander";
import { run } from "./run.js";
import { log } from "./logger.js";

const program = new Command();

program
  .name("se-export")
  .description("Lossless backup exporter for StreamElements account state")
  .version("0.1.0")
  .option("--jwt <token>", "StreamElements JWT (or set SE_JWT env var)")
  .option("--include-history", "include tips + activities history (off by default)", false)
  .option("--since <window>", "history window start (e.g. 90d, 2026-01-01)", "90d")
  .option("--out <dir>", "output directory", "./out")
  .option("--concurrency <n>", "max in-flight requests", (v) => parseInt(v, 10), 3)
  .option("--verbose", "verbose logging to stderr", false);

program.parse(process.argv);
const opts = program.opts();

if (opts.verbose) process.env.SE_EXPORT_VERBOSE = "1";

const jwt = opts.jwt ?? process.env.SE_JWT;
if (!jwt) {
  process.stderr.write("error: JWT required (pass --jwt or set SE_JWT)\n");
  process.exit(2);
}

try {
  const result = await run({
    jwt,
    includeHistory: opts.includeHistory,
    since: opts.since,
    outDir: opts.out,
    concurrency: opts.concurrency,
  });
  process.stdout.write(
    `bundle: ${result.bundleDir}\nzip:    ${result.zipPath} (${result.zipBytes} bytes)\nerrors: ${result.errorCount}\n`,
  );
  process.exit(0);
} catch (err) {
  log.error(err.stack ?? err.message ?? String(err));
  process.exit(1);
}
