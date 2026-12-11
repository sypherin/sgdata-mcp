# Changelog

## 0.5.6 - 2026-12-11

### Security

- **Dependencies patched; `npm audit --omit=dev` now reports 0.** zod 3 to
  4.6.7 (GHSA-mrhx-c7xc-m3w5, memory exhaustion on oversized collections,
  high), csv-parse 5 to 7.0.3 (moderate), cross-spawn (critical, transitive).
- Tool input schemas now come from zod 4's own `z.toJSONSchema` (draft-7,
  input mode) instead of zod-to-json-schema. All 87 tools keep the same
  properties, required fields and types as 0.5.3 (diffed); tools with no
  arguments no longer state `additionalProperties: false`.

### Fixes

- **Every cache now honours `SGDATA_MCP_CACHE_DIR`.** The ACRA result cache
  wrote into the installed package (`<pkg>/cache/acra`), which fails silently
  on a read-only or global install and loses the 24h retry-loop guard. It now
  lives at `<cache dir>/acra`. The dataset catalog moved from a hardcoded
  `~/.sgdata-mcp/catalog.json` to `<cache dir>/catalog.json` (the same place
  by default). Covered by `test/cache-dir.mjs`, which fails on 0.5.3.
- The ACRA smoke test now waits 180s. A cold ACRA lookup takes 25-120s (86s
  measured on 0.5.3) and the MCP SDK's default timeout is 60s.

## 0.5.5 - 2026-11-09

### New: two helper tools for small-context clients

- **`sg_tool_catalog`** lists every tool with its description. Pass a
  `filter` (e.g. `acra`, `hdb`, `carpark`) to get the matching tools' input
  schemas. More than 8 matches come back as name and description only, so an
  unfiltered call stays small.
- **`sg_dispatch`** calls any tool by name with a JSON `args` object. A client
  can expose just these two tools instead of all 87 schemas.

### Fixes

- **`sg_dispatch` now checks args against the target tool's schema**, the same
  path as a direct call. Before, defaults were not applied and a bad arg came
  back as a raw validation dump instead of `Invalid arguments for tool "X"`.
  Covered by `test/dispatch-validate.mjs`.
- **HDB resale search/stats with no town or flat_type now read the newest
  sales.** The one bounded page they fetch had no sort, so it was the
  dataset's natural order, Jan 2017: "current" stats were 2017 prices and a
  `month_from` on recent months matched nothing. Pages now come back
  `month desc`, which also keeps offset paging stable. Filtered results
  (town, flat_type) are newest first too, where they used to be oldest first. Covered by
  `test/hdb-recent.mjs` (live). `datastoreSearch` takes a `sort` option.
- **429 from data.gov.sg is retried** (waits Retry-After, else 1, 2, 4, 8s,
  at most 15s of waiting per request; one stderr line per retry) instead of
  failing the tool call. Other errors still fail at once. ACRA keeps its own tuned backoff and opts out.
  Covered by `test/retry-429.mjs`.
- **Dependencies:** `@modelcontextprotocol/sdk` 1.32.2 and transitive fixes
  (`npm audit --omit=dev`: 11 findings to 2). The 2 left need major bumps
  (`zod` 4, `csv-parse` 7) and stay for a later release; the server runs over
  stdio only, so the SDK's HTTP-transport advisories did not apply.
- `npm test` runs the offline and quick live checks; `npm run test:all-tools`
  calls every tool live.

## 0.5.4 — 2026-09-01

### Fixes: ACRA fan-out could hang for minutes (agent token death-spirals)

- **20s per-request hard timeout.** A hung data.gov.sg connection previously
  stalled a fetch forever; the MCP client timed out (-32001), retried, and
  burned tokens re-entering the same hang. Requests now fail fast via
  `AbortSignal.timeout`.
- **In-flight semaphore (≤3).** Measured live: data.gov.sg 429s the instant
  more than ~4-5 requests are in flight. The old concurrency-2 pool was slow
  (27-shard worst case ≈ 38s+, past typical MCP client timeouts); naive
  higher concurrency was *slower still* (82s measured — 429 backoff storms).
  A counting semaphore capping in-flight requests at 3 keeps fan-outs clean:
  cold 27-shard lookups now complete in seconds, no 429 storms.
- **24h disk result cache for `sg_acra_get_entity` / `sg_acra_search_entities`
  (hits AND not-founds).** The failure mode that motivated this release: an
  agent retried the same UEN lookup in a loop, each attempt re-fanning 27
  shards into the timeout. Repeated identical calls now return instantly.

## 0.5.0 — 2026-06-04

### New tools (13)

- **Real-time feeds** (new `api.data.gov.sg/v1` layer — live JSON, no download):
  `sg_psi` (air quality / PM2.5), `sg_weather_forecast` (2h + 24h),
  `sg_air_temperature`, `sg_rainfall`, `sg_carpark_availability` (live lots),
  and `sg_dengue_clusters` (live NEA clusters — current dengue, vs the frozen
  weekly bulletin).
- **SingStat tables**: `sg_household_income`, `sg_wages`, `sg_deaths`,
  `sg_marriages`, `sg_divorces`, `sg_trade`, `sg_labour_force`.

### Fixes

- **`sg_search_datasets` was broken** — data.gov.sg's `/datasets?q=` endpoint
  ignores the query, so it returned the same default list for every search. It
  now caches the full dataset catalog (metadata only, ~4.4k datasets, 24h TTL)
  and does real keyword scoring locally.
- **No more multi-GB local cache.** `acra_*` and `hdb_resale_*` tools used to
  download + ingest the entire 56 MB / 23 MB dataset into local SQLite on every
  use. They now query `datastore_search` server-side and fetch only the matching
  subset (e.g. a town filter pulls ~12k rows, not 232k) — zero local ingest.
- **FX tools fixed** (`sg_fx_rate` / `sg_fx_history` / `sg_fx_basket`). The MAS
  FX dataset's metadata endpoint 404s upstream (the old HTTP-500); they now read
  the live data via `datastore_search`.
- Fixed an HTTP-422 in the shared fetch helper — it sent `Content-Type: json`
  on bodyless GETs, which `datastore_search` rejects (broke every server-side
  acra/hdb query until caught in QC).

### Notes

- **`sg_acra_formations_by_ssic` is a heavy tool** (~1–3 min). ACRA's SSIC+year
  filter can't be pushed server-side, so it crawls 27 shards with 429 backoff;
  older years return a lower-bound count (`bounded: true`). Use the SingStat
  `sg_formations_*` tools for fast counts.

## 0.4.1 — 2026-06-04

### Bug fixes

- **`sg_dataset_query` hung on very large datasets.** It ingested the entire
  dataset into the local SQLite cache before querying, which blew the call's
  time budget on multi-hundred-MB datasets (e.g. Historical Rainfall, ~1.2 GB).
  It now size-gates: datasets over 20 MB are paged server-side via
  `datastore_search` (bounded, no full download), and if a large dataset has no
  server-side endpoint it returns a clear "too large — use the curated tool"
  error instead of hanging. A 60s ingest time-guard covers size-unreported
  datasets. Normal/small datasets are unchanged (fast cached SQL).
- **`sg_fx_rate` / `sg_fx_history` returned null/empty for ISO currency codes.**
  "USD" never matched the MAS label "US Dollar". Added an ISO-4217 → label map
  and space-insensitive matching, so `USD`, `GBP`, `JPY`, `EUR`, etc. resolve.

### Improvements

- **`sg_tourism_latest` now emits `data_freshness`.** STB's annual receipts
  dataset stops at 2014; the response now carries the same `frozen` freshness
  warning that `sg_disease_*` does, instead of presenting 2014 as current.
- **`_history` tools now return an `available` list on a no-match.** When a
  `crime_type` / `source` / `currency` filter matches nothing, the response
  includes the valid labels so callers can self-correct (was a silent empty).

## 0.4.0 — 2026-05-19

### Bug fixes

- **`sg_disease_*` was silently returning stale 2022 data.** MOH's Weekly
  Infectious Disease Bulletin dataset on data.gov.sg
  (`d_ca168b2cb763640d72c4600a68f9909e`) stopped updating at epi week
  2022-W52, and the tools surfaced the cached values without any indication
  to the caller. The data is now annotated with a `frozen` freshness level
  and a warning string pointing users to `moh.gov.sg`.
- **`sg_hdb_resale_stats` crashed with `RangeError: Maximum call stack size
  exceeded` on unfiltered calls.** `Math.min(...prices)` and
  `Math.max(...prices)` blew the call stack when `prices` had 200k+
  elements (one row per transaction since 2017). Replaced spread with a
  linear reducer.
- **`sg_fx_basket` failed with a raw 404 instead of degrading gracefully.**
  data.gov.sg's v2 metadata endpoint started returning 404 for the MAS FX
  dataset (`d_b2b7ffe00aaec3936ed379369fdf531b`) even though the underlying
  data is still queryable via the v1 `datastore_search` path. The downloader
  now falls back to cached rows if metadata is unreachable, and surfaces a
  helpful error message if no cache exists.
- Bumped MCP `serverInfo.version` from a hardcoded `0.3.0` to track
  `package.json` accurately.

### Feature: `data_freshness` metadata

Every `_latest` tool now returns a `data_freshness` block alongside the
data:

```json
{
  "data_freshness": {
    "last_period": "2026-Q1",
    "last_record_date": "2026-03-31",
    "age_days": 49,
    "level": "fresh",
    "warning": null
  }
}
```

`level` is `fresh`, `ok`, `stale`, or `frozen`. Cadence-aware thresholds:

| kind | stale at | frozen at |
|---|---|---|
| weekly | 21 days | 180 days |
| monthly | 60 days | 365 days |
| quarterly | 150 days | 540 days |
| annual | 540 days | 1095 days |

When `level` is `stale` or `frozen`, `warning` is a human-readable string
explaining the situation.

Wired into: `sg_disease_latest`, `sg_disease_trend`, `sg_coe_latest`,
`sg_gdp_latest`, `sg_cpi_latest`, `sg_unemployment_latest`,
`sg_population_latest`, `sg_ura_private_txn_latest`. Other tools will be
covered in subsequent point releases.

### Docs

- New `## Data freshness` section in README documenting the new field and
  listing known-frozen upstream datasets.
- Tool descriptions for the disease family now flag the upstream freeze
  inline so MCP clients (which surface tool descriptions to the model)
  warn appropriately without needing a separate read of the docs.

---

## 0.3.2 — 2026-04-10

Monthly business formations + cessations + net growth tools via SingStat
Table Builder.

## 0.3.1 — 2026-04-10

Annual formation counts by industry via SingStat Table Builder.

## 0.3.0 — 2026-04-10

8 new datasets, CLI mode, ASCII sparkline visualization, cross-dataset
correlation queries, natural language query routing.

## 0.2.0 — 2026-04-08

Initial public release.
