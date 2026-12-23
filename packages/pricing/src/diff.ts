import type { PriceDiffEntry, PriceList } from "./model";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function deepEqual(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  if (Array.isArray(left) && Array.isArray(right)) {
    return (
      left.length === right.length && left.every((entry, index) => deepEqual(entry, right[index]))
    );
  }
  if (isRecord(left) && isRecord(right)) {
    const leftKeys = Object.keys(left);
    const rightKeys = Object.keys(right);
    return (
      leftKeys.length === rightKeys.length &&
      leftKeys.every((key) => Object.hasOwn(right, key) && deepEqual(left[key], right[key]))
    );
  }
  return false;
}

function keyedArray(value: unknown): Map<string, unknown> | null {
  if (!Array.isArray(value)) return null;
  const map = new Map<string, unknown>();
  for (const entry of value) {
    if (!isRecord(entry) || typeof entry.key !== "string") return null;
    map.set(entry.key, entry);
  }
  return map;
}

function joinPath(base: string, key: string): string {
  return base.length > 0 ? `${base}.${key}` : key;
}

function walk(path: string, before: unknown, after: unknown, entries: PriceDiffEntry[]): void {
  if (deepEqual(before, after)) return;

  const beforeMap = keyedArray(before);
  const afterMap = keyedArray(after);
  if (beforeMap && afterMap) {
    const keys = [...new Set([...beforeMap.keys(), ...afterMap.keys()])].sort();
    for (const key of keys) {
      const entryPath = joinPath(path, key);
      if (!beforeMap.has(key)) {
        entries.push({ path: entryPath, kind: "added", after: afterMap.get(key) });
      } else if (!afterMap.has(key)) {
        entries.push({ path: entryPath, kind: "removed", before: beforeMap.get(key) });
      } else {
        walk(entryPath, beforeMap.get(key), afterMap.get(key), entries);
      }
    }
    return;
  }

  if (isRecord(before) && isRecord(after)) {
    const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].sort();
    for (const key of keys) {
      const entryPath = joinPath(path, key);
      const hasBefore = Object.hasOwn(before, key);
      const hasAfter = Object.hasOwn(after, key);
      if (!hasBefore) {
        entries.push({ path: entryPath, kind: "added", after: after[key] });
      } else if (!hasAfter) {
        entries.push({ path: entryPath, kind: "removed", before: before[key] });
      } else {
        walk(entryPath, before[key], after[key], entries);
      }
    }
    return;
  }

  entries.push({
    path: path || "$",
    kind: before === undefined ? "added" : after === undefined ? "removed" : "changed",
    ...(before === undefined ? {} : { before }),
    ...(after === undefined ? {} : { after }),
  });
}

export function diffPriceLists(from: PriceList, to: PriceList): PriceDiffEntry[] {
  const entries: PriceDiffEntry[] = [];
  walk("", from, to, entries);
  return entries;
}
