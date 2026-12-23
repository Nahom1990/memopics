import { describe, expect, it } from "vitest";

import {
  coverUnitForSize,
  computePrintabilityMatrix,
  evaluateCombination,
  interiorUnitForSize,
  matrixKey,
  type PrintabilityResult,
} from "./printability";
import { seedProductRules } from "@photobook/projects";

function rule(key: string) {
  const size = seedProductRules.sizes.find((entry) => entry.key === key);
  if (!size) throw new Error(`Missing seed size ${key}`);
  return size;
}

function withPrinter(
  input = seedProductRules,
  printer: Partial<(typeof input.equipment)[number]> & {
    key: string;
    name: string;
    maxWidthMm: number | null;
    maxHeightMm: number | null;
  },
) {
  const rules = structuredClone(input);
  rules.equipment.push({
    kind: "roll-fed",
    status: "in_service",
    minWidthMm: 0,
    minHeightMm: 0,
    marginMm: 0,
    borderless: true,
    rotationAllowed: true,
    duplex: false,
    paperMinGsm: null,
    paperMaxGsm: null,
    notes: "",
    costFactor: 1,
    sortOrder: 100,
    ...printer,
  });
  return rules;
}

function find(
  matrix: Record<string, PrintabilityResult>,
  size: string,
  binding: string,
  cover = "softcover",
) {
  return matrix[matrixKey(size, binding, cover)]!;
}

describe("printability units", () => {
  it("uses a full spread with bleed for lay-flat and a single page for other bindings", () => {
    const layflat = interiorUnitForSize(rule("a5"), "layflat", seedProductRules);
    const hardcover = interiorUnitForSize(rule("a5"), "hardcover", seedProductRules);
    expect(layflat.widthMm).toBe(148 * 2 + 6);
    expect(layflat.heightMm).toBe(210 + 6);
    expect(hardcover.widthMm).toBe(148 + 6);
    expect(hardcover.heightMm).toBe(210 + 6);
  });

  it("builds the cover wrap from back + spine + front + turn-ins + bleed", () => {
    const cover = coverUnitForSize(rule("a5"), "hardcover", seedProductRules);
    expect(cover.widthMm).toBe(148 * 2 + 10 + 18 * 2 + 6);
    expect(cover.heightMm).toBe(210 + 18 * 2 + 6);
    expect(cover.spineMm).toBe(10);
  });
});

describe("printability matrix", () => {
  it("evaluates every catalog size × binding × cover with no hard-coded printer list", () => {
    const matrix = computePrintabilityMatrix(seedProductRules);
    expect(Object.keys(matrix)).toHaveLength(
      seedProductRules.sizes.length *
        seedProductRules.bindings.length *
        seedProductRules.covers.length,
    );
    expect(find(matrix, "20x20", "hardcover").status).toBe("fits in-house");
  });

  it("names the printer and millimetre shortfall for an oversized cover", () => {
    const result = evaluateCombination(rule("a4"), "hardcover", "softcover", seedProductRules);
    expect(result.printable).toBe(false);
    expect(result.cover.printable).toBe(false);
    expect(result.cover.status).toMatch(/does not fit \(by 10 mm on Epson L18050\)/);
    expect(result.reason).toContain("A4 portrait");
    expect(result.productionSnapshot.cover.status).toContain("Epson L18050");
  });

  it("allows interior and cover to recommend different printers", () => {
    const rules = structuredClone(seedProductRules);
    rules.equipment.push({
      key: "cover-only",
      name: "Cover-only sheet",
      kind: "sheet-fed",
      status: "in_service",
      maxWidthMm: 460,
      maxHeightMm: 460,
      minWidthMm: 410,
      minHeightMm: 220,
      marginMm: 0,
      borderless: true,
      rotationAllowed: true,
      duplex: false,
      paperMinGsm: null,
      paperMaxGsm: null,
      notes: "",
      costFactor: 1,
      sortOrder: 90,
    });
    const result = evaluateCombination(rule("20x20"), "hardcover", "softcover", rules);
    expect(result.interior.recommendedPrinter?.name).toBe("Epson L18050");
    expect(result.interior.fittingPrinters.map((entry) => entry.name)).not.toContain(
      "Cover-only sheet",
    );
    expect(result.cover.fittingPrinters.map((entry) => entry.name)).toContain("Cover-only sheet");
  });

  it("unlocks large lay-flat sizes with a fictional 24-inch roll printer without code changes", () => {
    const before = computePrintabilityMatrix(seedProductRules);
    expect(find(before, "40x40", "layflat").printable).toBe(false);
    expect(find(before, "a3-landscape", "layflat").printable).toBe(false);

    const rules = withPrinter(seedProductRules, {
      key: "roll-24-inch",
      name: "24-inch roll printer",
      maxWidthMm: 610,
      maxHeightMm: null,
    });
    const after = computePrintabilityMatrix(rules);
    expect(find(after, "40x40", "layflat").printable).toBe(true);
    expect(find(after, "40x40", "layflat").status).toBe("fits in-house");
    expect(find(after, "a3-landscape", "layflat").printable).toBe(true);
    expect(
      Object.values(after).filter(
        (entry) =>
          entry.applicable &&
          entry.printable &&
          !before[matrixKey(entry.sizeKey, entry.bindingKey, entry.coverKey)]?.printable,
      ).length,
    ).toBeGreaterThan(0);
  });

  it("blocks an otherwise printable unit with a 330 mm finishing cutter", () => {
    const rules = structuredClone(seedProductRules);
    rules.equipment.push({
      key: "cutter-330",
      name: "330 mm cutter",
      kind: "guillotine",
      status: "in_service",
      maxWidthMm: 330,
      maxHeightMm: null,
      minWidthMm: null,
      minHeightMm: null,
      marginMm: 0,
      borderless: true,
      rotationAllowed: true,
      duplex: false,
      paperMinGsm: null,
      paperMaxGsm: null,
      notes: "",
      costFactor: 1,
      sortOrder: 100,
    });
    const result = evaluateCombination(rule("20x20"), "layflat", "softcover", rules);
    expect(result.printable).toBe(false);
    expect(result.interior.status).toContain("blocked by finishing equipment");
    expect(result.interior.status).toContain("330 mm cutter");
    expect(result.interior.status).toMatch(/by \d+(\.\d+)? mm/);
  });

  it("treats empty finishing limits as not checked rather than blocking", () => {
    const rules = structuredClone(seedProductRules);
    rules.equipment.push({
      key: "cutter-unchecked",
      name: "Cutter with unknown limit",
      kind: "guillotine",
      status: "in_service",
      maxWidthMm: null,
      maxHeightMm: null,
      minWidthMm: null,
      minHeightMm: null,
      marginMm: 0,
      borderless: true,
      rotationAllowed: true,
      duplex: false,
      paperMinGsm: null,
      paperMaxGsm: null,
      notes: "",
      costFactor: 1,
      sortOrder: 101,
    });
    const result = evaluateCombination(rule("20x20"), "hardcover", "softcover", rules);
    expect(result.printable).toBe(true);
    const finishing = result.interior.finishing.find((entry) => entry.key === "cutter-unchecked");
    expect(finishing).toMatchObject({ checked: false, fits: true });
  });

  it("reports outsourced-only fits without calling them in-house", () => {
    const rules = structuredClone(seedProductRules);
    for (const entry of rules.equipment) {
      if (entry.kind !== "outsourced") continue;
      entry.status = "in_service";
    }
    const result = evaluateCombination(rule("a3"), "layflat", "softcover", rules);
    expect(result.printable).toBe(true);
    expect(result.inHouse).toBe(false);
    expect(result.interior.status).toBe("fits outsourced only");
  });
});
