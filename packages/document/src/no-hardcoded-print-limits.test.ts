import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = fileURLToPath(new URL("../../..", import.meta.url));
const skipped = new Set(["node_modules", ".next", "dist", "coverage", ".turbo", "screenshots"]);
const codeExtensions = new Set([".ts", ".tsx", ".js", ".mjs", ".json", ".sql"]);

async function files(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map(async (entry) => {
      if (skipped.has(entry.name)) return [];
      const path = join(directory, entry.name);
      if (entry.isDirectory()) return files(path);
      return codeExtensions.has(entry.name.slice(entry.name.lastIndexOf("."))) ? [path] : [];
    }),
  );
  return nested.flat();
}

describe("print limits are data, not code", () => {
  it("has no hard-coded printer or paper limits outside seeds, migrations and tests", async () => {
    const paths = [
      ...(await files(join(root, "apps"))),
      ...(await files(join(root, "packages"))),
    ].filter(
      (path) =>
        !path.includes(`${join("packages", "projects", "src", "seed-catalog.ts")}`) &&
        !path.includes(`${join("packages", "db", "migrations")}`) &&
        !path.includes("node_modules") &&
        !/\.(test|spec)\.(ts|tsx)$/.test(path),
    );
    const offenders: string[] = [];
    for (const path of paths) {
      const text = await readFile(path, "utf8");
      if (/maxPaperWidthMm|maxPaperHeightMm|A3\+|Epson L18050/.test(text)) {
        offenders.push(path.replace(`${root}/`, ""));
      }
    }
    expect(offenders).toEqual([]);
  });
});
