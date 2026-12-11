/**
 * One place that decides where sgdata-mcp keeps its files on disk.
 *
 * SGDATA_MCP_CACHE_DIR wins when set; otherwise ~/.sgdata-mcp. Read at call
 * time (not import time) so a test or a host can set the variable before use.
 * Every cache (SQLite datasets, catalog, ACRA results) lives under this root,
 * never inside the installed package, which may be read-only.
 */
import { homedir } from "node:os";
import path from "node:path";

export function resolveCacheDir(): string {
  const override = process.env["SGDATA_MCP_CACHE_DIR"];
  if (override && override.trim().length > 0) return path.resolve(override);
  return path.join(homedir(), ".sgdata-mcp");
}
