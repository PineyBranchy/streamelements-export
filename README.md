# streamelements-export

Lossless backup exporter for [StreamElements](https://streamelements.com) account
state. Pulls your channel config, chatbot, overlays, loyalty leaderboard, and
(optionally) tip + activity history into a portable zip bundle.

## Why

StreamElements is in an uncertain state (acquisition rumors / possible shutdown
with a short asset-retrieval window). This tool lets you grab a complete,
byte-faithful snapshot of your account *now*, while the API is still up, so
that whatever happens next you still have your data.

The archive is meant for **preservation**, not migration. If you later want to
move to another platform, this bundle is the source material — the tool itself
doesn't push anything to Streamlabs / Fossabot / etc.

## What's in a bundle

```
{streamer}-{YYYY-MM-DD}/
  manifest.json          export metadata, counts, error log
  config/
    channel.json         /channels/me
    commands-*.json      chatbot commands (custom + default)
    timers.json
    modules.json         loyalty, gambling, raffles, currency
    spam-filters.json
    quotes.json
    bot.json, counters.json, loyalty.json
    tipping.json         tip page config (NOT tip history)
    store-items.json
    overlays-index.json
    overlays/{id}.json   full widget JSON per overlay
  loyalty/
    leaderboard-current.json
    leaderboard-alltime.json
  history/               only with --include-history
    tips.json
    activities.json.gz
  assets/
    {sha256}.{ext}       CDN media mirrored by content hash
    index.json           CDN URL → local file map
```

The whole directory is also zipped alongside it.

API JSON is saved exactly as the SE API returned it — no URL rewriting, no
normalization. CDN assets are downloaded to `assets/` keyed by sha256;
overlay JSON keeps its original `cdn.streamelements.com` URLs untouched.

## Requirements

- Node.js 20 or newer
- A StreamElements JWT (see below)

## Install

```bash
git clone https://github.com/PineyBranchy/streamelements-export.git
cd streamelements-export
pnpm install     # or: npm install
```

## Get your JWT

1. Log into [StreamElements](https://streamelements.com).
2. Open your account menu → **Channels**.
3. Click **Show secrets** on your channel row.
4. Copy the **JWT Token** value. (Same token Streamlabs' importer asks for.)

This token has **full access** to your SE account. Treat it like a password:
don't paste it into chat, don't commit it, don't share screenshots of it. If
it leaks, you can rotate it from the same screen.

## Usage

Pass the JWT as a flag:

```bash
node src/cli.js --jwt eyJhbGciOi...
```

…or via environment variable (recommended — keeps the token out of your shell
history):

```bash
export SE_JWT=eyJhbGciOi...
node src/cli.js
```

Or copy `.env.example` to `.env`, fill in `SE_JWT`, and load it however you
prefer (the tool itself doesn't auto-load `.env`).

### Options

| Flag | Default | Description |
| --- | --- | --- |
| `--jwt <token>` | — | StreamElements JWT (or set `SE_JWT`) |
| `--include-history` | `false` | Include tip history + activities firehose |
| `--since <window>` | `90d` | History window start, e.g. `90d`, `2026-01-01` |
| `--out <dir>` | `./out` | Output directory |
| `--concurrency <n>` | `3` | Max in-flight API requests |
| `--verbose` | `false` | Verbose logging to stderr |

### Examples

Default export (config + overlays + assets + leaderboard, no history):

```bash
node src/cli.js --jwt $SE_JWT
```

Include the last 90 days of tips + activities:

```bash
node src/cli.js --jwt $SE_JWT --include-history
```

Include all-time history into a custom output folder:

```bash
node src/cli.js --jwt $SE_JWT --include-history --since 2018-01-01 --out ./backups
```

Verbose, with reduced concurrency (gentler on the SE API if it's rate-limiting):

```bash
node src/cli.js --jwt $SE_JWT --concurrency 2 --verbose
```

When the run finishes you'll get the path to the bundle directory, the
matching `.zip`, and the number of endpoints that errored (also recorded
inside `manifest.json` under `errors`).

## Notes

- **Sensitive history is opt-in.** Tip history contains donor names + amounts
  and activities contains full follow/sub/raid/cheer/tip metadata. Neither is
  included unless you pass `--include-history`.
- **One failing endpoint doesn't kill the export.** Each endpoint's failure is
  logged in `manifest.json` `errors[]` and the rest of the bundle continues.
- **CDN asset discovery is best-effort.** The tool scans every fetched JSON
  blob (including overlay widget HTML/CSS/JS string literals) for
  `cdn.streamelements.com/uploads/...` URLs and mirrors them locally. SE stock
  assets and super-theme bundles are picked up the same way.
- **The JWT is never written to disk** by this tool — not to the manifest, not
  to logs, not to any cache. It only exists in the process memory of the run.

## License

[MIT](./LICENSE) — © 2026 PineyBranchy
