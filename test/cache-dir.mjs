// cache-dir: SGDATA_MCP_CACHE_DIR must hold EVERY cache. Before 0.5.6 the ACRA
// result cache wrote into the installed package (<pkg>/cache/acra), which fails
// silently on a read-only install and ignores the variable. This test runs a
// cold ACRA lookup (live data.gov.sg fan-out, 25-120s) against an empty dir.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { mkdtempSync, readdirSync, existsSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const dir = mkdtempSync(path.join(tmpdir(), "sgdata-cache-test-"));
const pkgAcra = path.resolve("cache", "acra");
const pkgBefore = existsSync(pkgAcra) ? statSync(pkgAcra).mtimeMs : null;

// The SDK passes only a safe subset of env vars to the child: pass ours explicitly.
const transport = new StdioClientTransport({
  command: process.execPath,
  args: ["dist/mcp-server.js"],
  env: { ...process.env, SGDATA_MCP_CACHE_DIR: dir },
  stderr: "ignore",
});
const client = new Client({ name: "cache-dir-test", version: "0.0.0" });
await client.connect(transport);

let failed = 0;
const check = (ok, label, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${detail ? "  " + detail : ""}`);
  if (!ok) failed++;
};

const t0 = Date.now();
const res = await client.callTool(
  { name: "sg_acra_get_entity", arguments: { uen: "196800306E" } },
  undefined,
  { timeout: 180000 }, // cold fan-out; SDK default is 60s
);
const ms = Date.now() - t0;
const body = JSON.parse(res.content[0].text);
check(body.found === true && /DBS/i.test(JSON.stringify(body.entity)), "cold ACRA lookup finds DBS", `${ms}ms`);

const acraDir = path.join(dir, "acra");
const files = existsSync(acraDir) ? readdirSync(acraDir).filter((f) => f.endsWith(".json")) : [];
check(files.length >= 1, "ACRA result cached under SGDATA_MCP_CACHE_DIR/acra", `${files.length} file(s)`);
check(existsSync(path.join(dir, "sgdata.sqlite")), "SQLite cache under SGDATA_MCP_CACHE_DIR");

const pkgAfter = existsSync(pkgAcra) ? statSync(pkgAcra).mtimeMs : null;
check(pkgAfter === pkgBefore, "nothing written into the package's own cache/acra");

await client.close();
console.log(failed ? `${failed} check(s) failed` : "4 checks passed");
process.exit(failed ? 1 : 0);
