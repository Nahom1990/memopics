// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";

import type { ProjectPhoto } from "@/lib/project-client";

import {
  comparePhotos,
  defaultDirectionFor,
  defaultPhotoView,
  filterPhotos,
  hasPhotoWarning,
  photoFilterCounts,
  photoOrientation,
  readPhotoView,
  sortPhotos,
  writePhotoView,
} from "./photo-sort";

function photo(id: string, overrides: Partial<ProjectPhoto> = {}): ProjectPhoto {
  return {
    id,
    state: "ready",
    filename: `${id}.jpg`,
    width: 1800,
    height: 1200,
    warnings: [],
    failureReason: null,
    thumbUrl: null,
    previewUrl: null,
    createdAt: `2026-01-${String(((Number(id.replace(/\D/g, "")) || 1) % 28) + 1).padStart(2, "0")}T00:00:00.000Z`,
    capturedAt: null,
    blurScore: null,
    dpi: {},
    ...overrides,
  };
}

const usage = new Map<string, number>([
  ["a", 2],
  ["b", 0],
  ["c", 1],
]);

afterEach(() => {
  window.localStorage.clear();
});

describe("photo sorting", () => {
  it("keeps missing EXIF dates last in both directions", () => {
    const photos = [
      photo("missing"),
      photo("old", { capturedAt: "2020-01-01T00:00:00.000Z" }),
      photo("new", { capturedAt: "2024-01-01T00:00:00.000Z" }),
    ];
    expect(
      sortPhotos(photos, usage, { key: "taken", direction: "desc" }).map((entry) => entry.id),
    ).toEqual(["new", "old", "missing"]);
    expect(
      sortPhotos(photos, usage, { key: "taken", direction: "asc" }).map((entry) => entry.id),
    ).toEqual(["old", "new", "missing"]);
  });

  it("sorts names naturally and keeps ties stable", () => {
    const photos = [
      photo("one", { filename: "photo-10.jpg" }),
      photo("two", { filename: "photo-2.jpg" }),
      photo("three", { filename: "Photo-2.jpg" }),
    ];
    expect(
      sortPhotos(photos, usage, { key: "name", direction: "asc" }).map((entry) => entry.filename),
    ).toEqual(["photo-2.jpg", "Photo-2.jpg", "photo-10.jpg"]);
    expect(
      sortPhotos(photos, usage, { key: "name", direction: "desc" }).map((entry) => entry.filename),
    ).toEqual(["photo-10.jpg", "photo-2.jpg", "Photo-2.jpg"]);
  });

  it("sorts by usage, unused first, orientation and quality", () => {
    const photos = [
      photo("a"),
      photo("b", { width: 1200, height: 1800 }),
      photo("c", { width: 1200, height: 1200, warnings: [{ code: "x", message: "warning" }] }),
    ];
    expect(
      sortPhotos(photos, usage, { key: "used", direction: "desc" }).map((entry) => entry.id),
    ).toEqual(["a", "c", "b"]);
    expect(
      sortPhotos(photos, usage, { key: "unused", direction: "asc" }).map((entry) => entry.id),
    ).toEqual(["b", "c", "a"]);
    expect(
      sortPhotos(photos, usage, { key: "orientation", direction: "asc" }).map((entry) =>
        photoOrientation(entry),
      ),
    ).toEqual(["portrait", "landscape", "square"]);
    expect(sortPhotos(photos, usage, { key: "quality", direction: "asc" }).at(-1)?.id).toBe("c");
    expect(sortPhotos(photos, usage, { key: "quality", direction: "desc" }).at(-1)?.id).toBe("c");
  });

  it("sorts resolution descending with unknown sizes last", () => {
    const photos = [
      photo("small", { width: 1200, height: 800 }),
      photo("unknown", { width: null, height: null }),
      photo("large", { width: 4000, height: 3000 }),
    ];
    expect(
      sortPhotos(photos, usage, { key: "resolution", direction: "desc" }).map((entry) => entry.id),
    ).toEqual(["large", "small", "unknown"]);
    expect(
      sortPhotos(photos, usage, { key: "resolution", direction: "asc" }).map((entry) => entry.id),
    ).toEqual(["small", "large", "unknown"]);
  });

  it("compares ties and missing data without dropping photos", () => {
    const left = photo("left", { capturedAt: null });
    const right = photo("right", { capturedAt: "2026-01-01T00:00:00.000Z" });
    expect(comparePhotos(left, right, "taken", "asc", usage)).toBe(0);
    expect(comparePhotos(left, right, "resolution", "asc", usage)).toBe(0);
    expect(hasPhotoWarning(photo("x", { state: "warning" }))).toBe(true);
  });
});

describe("photo filters", () => {
  const photos = [
    photo("a"),
    photo("b", { width: 1200, height: 1800 }),
    photo("c", { warnings: [{ code: "x", message: "warning" }] }),
    photo("d", { width: 1200, height: 1200 }),
  ];

  it("counts every filter and composes with a hide-used list", () => {
    const counts = photoFilterCounts(photos, usage);
    expect(counts).toMatchObject({
      all: 4,
      unused: 2,
      used: 2,
      warnings: 1,
      portrait: 1,
      landscape: 2,
    });
    const unused = filterPhotos(photos, usage, "unused");
    const used = filterPhotos(photos, usage, "used");
    expect(unused.map((entry) => entry.id)).toEqual(["b", "d"]);
    expect(used.map((entry) => entry.id)).toEqual(["a", "c"]);
    expect(filterPhotos(photos, usage, "warnings").map((entry) => entry.id)).toEqual(["c"]);
    expect(filterPhotos(photos, usage, "portrait").map((entry) => entry.id)).toEqual(["b"]);
    expect(filterPhotos(photos, usage, "landscape").map((entry) => entry.id)).toEqual(["a", "c"]);
  });

  it("sorts 80+ photos with missing names and EXIF without losing entries", () => {
    const many = Array.from({ length: 90 }, (_, index) =>
      photo(`p${index}`, {
        filename: index % 7 === 0 ? "" : `photo-${index}.jpg`,
        capturedAt: index % 5 === 0 ? null : `202${index % 6}-01-01T00:00:00.000Z`,
        width: index % 4 === 0 ? null : 1000 + index,
        height: index % 4 === 0 ? null : 700 + index,
      }),
    );
    for (const key of [
      "added",
      "taken",
      "name",
      "used",
      "unused",
      "orientation",
      "quality",
      "resolution",
    ] as const) {
      const sorted = sortPhotos(many, usage, { key, direction: defaultDirectionFor(key) });
      expect(sorted).toHaveLength(many.length);
      expect(new Set(sorted.map((entry) => entry.id)).size).toBe(many.length);
    }
  });
});

describe("photo view persistence", () => {
  it("round-trips a per-project sort, direction and filter", () => {
    expect(readPhotoView("project-a")).toEqual(defaultPhotoView);
    writePhotoView("project-a", {
      key: "quality",
      direction: "asc",
      filter: "warnings",
    });
    expect(readPhotoView("project-a")).toEqual({
      key: "quality",
      direction: "asc",
      filter: "warnings",
    });
    expect(readPhotoView("project-b")).toEqual(defaultPhotoView);
  });

  it("ignores corrupt or unknown stored values", () => {
    window.localStorage.setItem("luma:images-view:project-a", "{not json");
    expect(readPhotoView("project-a")).toEqual(defaultPhotoView);
    window.localStorage.setItem(
      "luma:images-view:project-a",
      JSON.stringify({ key: "nope", direction: "sideways", filter: "purple" }),
    );
    expect(readPhotoView("project-a")).toEqual(defaultPhotoView);
  });
});
