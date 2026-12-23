import {
  bindingKeys,
  coverKeys,
  coverWrapMm,
  effectivePageLimits,
  getBinding,
  getCover,
  getSize,
  spineWidthForBinding,
  type BindingKey,
  type CoverKey,
  type EquipmentRule,
  type ProductRules,
  type SizeRule,
} from "@photobook/projects";

export type MatrixStatus =
  "fits in-house" | "fits outsourced only" | "does not fit" | "blocked by finishing equipment";

export interface PrintUnit {
  kind: "interior" | "cover";
  label: string;
  widthMm: number;
  heightMm: number;
  bleedMm: number;
  spineMm: number;
  turnInMm: number;
  pagesPerSheet: number;
}

export interface PrinterFit {
  key: string;
  name: string;
  kind: EquipmentRule["kind"];
  inHouse: boolean;
  fits: boolean;
  shortfallMm: number;
  requiredWidthMm: number;
  requiredHeightMm: number;
  availableWidthMm: number | null;
  availableHeightMm: number | null;
  rotationUsed: boolean;
  reason: string;
}

export interface FinishingFit {
  key: string;
  name: string;
  kind: EquipmentRule["kind"];
  checked: boolean;
  fits: boolean;
  shortfallMm: number;
  limitLabel: string;
}

export interface UnitPrintability {
  unit: PrintUnit;
  printers: PrinterFit[];
  fittingPrinters: PrinterFit[];
  recommendedPrinter: PrinterFit | null;
  finishing: FinishingFit[];
  finishingBlocked: { key: string; name: string; shortfallMm: number; limitLabel: string } | null;
  status: string;
  printable: boolean;
  inHouse: boolean;
  reason: string;
}

export interface PrintabilityResult {
  sizeKey: string;
  bindingKey: BindingKey;
  coverKey: CoverKey;
  applicable: boolean;
  sizeLabel: string;
  bindingLabel: string;
  coverLabel: string;
  interior: UnitPrintability;
  cover: UnitPrintability;
  printable: boolean;
  inHouse: boolean;
  recommendedPrinter: PrinterFit | null;
  interiorPrinter: PrinterFit | null;
  coverPrinter: PrinterFit | null;
  status: string;
  reason: string;
  productionSnapshot: {
    sizeKey: string;
    bindingKey: BindingKey;
    coverKey: CoverKey;
    interior: { printerKey: string | null; printerName: string | null; status: string };
    cover: { printerKey: string | null; printerName: string | null; status: string };
    recommendedPrinterKey: string | null;
    recommendedPrinterName: string | null;
  };
}

export type PrintabilityMatrix = Record<string, PrintabilityResult>;

export function matrixKey(sizeKey: string, bindingKey: string, coverKey: string): string {
  return `${sizeKey}|${bindingKey}|${coverKey}`;
}

export function formatMm(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

function isFinishing(kind: EquipmentRule["kind"]): boolean {
  return (
    kind === "guillotine" ||
    kind === "laminator" ||
    kind === "book-press" ||
    kind === "wire-o-binder" ||
    kind === "case-maker"
  );
}

export function isInHousePrinter(equipment: EquipmentRule): boolean {
  return equipment.kind === "sheet-fed" || equipment.kind === "roll-fed";
}

export function interiorUnitForSize(
  size: SizeRule,
  binding: BindingKey,
  rules: ProductRules,
): PrintUnit {
  void rules;
  const bleed = size.bleedMm;
  const spread = binding === "layflat";
  return {
    kind: "interior",
    label: spread ? "Lay-flat spread with bleed" : "Single page with bleed",
    widthMm: size.trimWidthMm * (spread ? 2 : 1) + bleed * 2,
    heightMm: size.trimHeightMm + bleed * 2,
    bleedMm: bleed,
    spineMm: 0,
    turnInMm: 0,
    pagesPerSheet: spread ? 2 : 1,
  };
}

export function coverUnitForSize(
  size: SizeRule,
  binding: BindingKey,
  rules: ProductRules,
): PrintUnit {
  const spineMm = spineWidthForBinding(size, binding, rules);
  const wrap = coverWrapMm({ size: size.key, binding, pageCount: 0 }, rules);
  // Compute from snapshot values so a size returned by matrix always matches coverWrapMm.
  void wrap;
  const widthMm = size.trimWidthMm * 2 + spineMm + size.coverTurnInMm * 2 + size.bleedMm * 2;
  const heightMm = size.trimHeightMm + size.coverTurnInMm * 2 + size.bleedMm * 2;
  return {
    kind: "cover",
    label: "Cover wrap (back + spine + front + turn-ins + bleed)",
    widthMm,
    heightMm,
    bleedMm: size.bleedMm,
    spineMm,
    turnInMm: size.coverTurnInMm,
    pagesPerSheet: 1,
  };
}

function availableDimensions(printer: EquipmentRule): {
  widthMm: number | null;
  heightMm: number | null;
} {
  const margin = printer.borderless ? 0 : Math.max(0, printer.marginMm) * 2;
  return {
    widthMm: printer.maxWidthMm === null ? null : Math.max(0, printer.maxWidthMm - margin),
    heightMm: printer.maxHeightMm === null ? null : Math.max(0, printer.maxHeightMm - margin),
  };
}

function shortfallForOrientation(
  requiredWidthMm: number,
  requiredHeightMm: number,
  availableWidthMm: number | null,
  availableHeightMm: number | null,
  printer: EquipmentRule,
): { fits: boolean; shortfallMm: number } | null {
  const minWidth = printer.minWidthMm ?? 0;
  const minHeight = printer.minHeightMm ?? 0;
  if (requiredWidthMm + 0.001 < minWidth || requiredHeightMm + 0.001 < minHeight) return null;
  const widthShort =
    availableWidthMm === null ? 0 : Math.max(0, requiredWidthMm - availableWidthMm);
  const heightShort =
    availableHeightMm === null ? 0 : Math.max(0, requiredHeightMm - availableHeightMm);
  return {
    fits: widthShort <= 0.001 && heightShort <= 0.001,
    shortfallMm: Math.max(widthShort, heightShort),
  };
}

export function fitPrintUnitOnPrinter(unit: PrintUnit, printer: EquipmentRule): PrinterFit {
  const available = availableDimensions(printer);
  const inHouse = isInHousePrinter(printer);
  const orientations: Array<{ rotated: boolean; w: number; h: number }> = [
    { rotated: false, w: unit.widthMm, h: unit.heightMm },
  ];
  if (printer.rotationAllowed && unit.widthMm !== unit.heightMm) {
    orientations.push({ rotated: true, w: unit.heightMm, h: unit.widthMm });
  }
  let best: {
    rotated: boolean;
    fits: boolean;
    shortfallMm: number;
    requiredWidthMm: number;
    requiredHeightMm: number;
  } | null = null;
  for (const orientation of orientations) {
    const result = shortfallForOrientation(
      orientation.w,
      orientation.h,
      available.widthMm,
      available.heightMm,
      printer,
    );
    if (!result) continue;
    const normalized = {
      rotated: orientation.rotated,
      fits: result.fits,
      shortfallMm: result.shortfallMm,
      requiredWidthMm: orientation.w,
      requiredHeightMm: orientation.h,
    };
    if (
      !best ||
      (normalized.fits && !best.fits) ||
      (normalized.fits === best.fits && normalized.shortfallMm < best.shortfallMm)
    ) {
      best = normalized;
    }
  }

  if (!best) {
    const orientation = orientations[0]!;
    best = {
      rotated: false,
      fits: false,
      shortfallMm: 0,
      requiredWidthMm: orientation.w,
      requiredHeightMm: orientation.h,
    };
  }

  const reason = best.fits
    ? `${printer.name} fits${best.rotated ? " when rotated 90°" : ""}.`
    : `${printer.name} is short by ${formatMm(best.shortfallMm)} mm.`;

  return {
    key: printer.key,
    name: printer.name,
    kind: printer.kind,
    inHouse,
    fits: best.fits,
    shortfallMm: best.shortfallMm,
    requiredWidthMm: best.requiredWidthMm,
    requiredHeightMm: best.requiredHeightMm,
    availableWidthMm: printer.maxWidthMm === null ? null : available.widthMm,
    availableHeightMm: printer.maxHeightMm === null ? null : available.heightMm,
    rotationUsed: best.rotated,
    reason,
  };
}

function finishingRequirement(
  unit: PrintUnit,
  equipment: EquipmentRule,
): {
  checked: boolean;
  shortfallMm: number;
  limitLabel: string;
} {
  const longSide = Math.max(unit.widthMm, unit.heightMm);
  const shortSide = Math.min(unit.widthMm, unit.heightMm);
  const maxW = equipment.maxWidthMm;
  const maxH = equipment.maxHeightMm;

  if (equipment.kind === "guillotine") {
    if (maxW === null) return { checked: false, shortfallMm: 0, limitLabel: "maximum cut length" };
    return {
      checked: true,
      shortfallMm: Math.max(0, longSide - maxW),
      limitLabel: "maximum cut length",
    };
  }
  if (equipment.kind === "laminator") {
    if (maxW === null) return { checked: false, shortfallMm: 0, limitLabel: "maximum width" };
    return {
      checked: true,
      shortfallMm: Math.max(0, longSide - maxW),
      limitLabel: "maximum width",
    };
  }
  if (equipment.kind === "wire-o-binder") {
    if (maxW === null) return { checked: false, shortfallMm: 0, limitLabel: "maximum bind length" };
    return {
      checked: true,
      shortfallMm: Math.max(0, longSide - maxW),
      limitLabel: "maximum bind length",
    };
  }
  // Book press and hardcover case-maker specify maximum width × height.
  if (maxW === null && maxH === null) {
    return { checked: false, shortfallMm: 0, limitLabel: "maximum size" };
  }
  const limitWidth = maxW ?? Number.POSITIVE_INFINITY;
  const limitHeight = maxH ?? Number.POSITIVE_INFINITY;
  const candidates = [
    { w: unit.widthMm, h: unit.heightMm },
    { w: unit.heightMm, h: unit.widthMm },
  ];
  const bestShortfall = Math.min(
    ...candidates.map((candidate) =>
      Math.max(
        0,
        limitWidth === Infinity ? 0 : candidate.w - limitWidth,
        limitHeight === Infinity ? 0 : candidate.h - limitHeight,
      ),
    ),
  );
  void shortSide;
  return {
    checked: true,
    shortfallMm: bestShortfall,
    limitLabel: "maximum size",
  };
}

function recommendedPrinter(printers: PrinterFit[], equipment: EquipmentRule[]): PrinterFit | null {
  const fitting = printers.filter((printer) => printer.fits);
  if (fitting.length === 0) return null;
  const byKey = new Map(equipment.map((entry) => [entry.key, entry]));
  const rank = (fit: PrinterFit) => {
    const entry = byKey.get(fit.key);
    if (!entry) return Number.POSITIVE_INFINITY;
    if (fit.inHouse && entry.kind === "sheet-fed") {
      return entry.maxWidthMm === null || entry.maxHeightMm === null
        ? (entry.maxWidthMm ?? Number.POSITIVE_INFINITY)
        : entry.maxWidthMm * entry.maxHeightMm;
    }
    if (fit.inHouse && entry.kind === "roll-fed") {
      // Prefer a narrow roll over a wider roll; length is normally unlimited.
      return 1_000_000 + (entry.maxWidthMm ?? Number.POSITIVE_INFINITY);
    }
    return 2_000_000 + (entry.costFactor ?? 1) * 1000 + (entry.sortOrder ?? 0);
  };
  return [...fitting].sort((left, right) => rank(left) - rank(right))[0] ?? null;
}

function statusFromFits(
  finishingBlocked: UnitPrintability["finishingBlocked"],
  printers: PrinterFit[],
  fitting: PrinterFit[],
): { status: string; reason: string } {
  if (finishingBlocked) {
    return {
      status: `blocked by finishing equipment (${finishingBlocked.name}, by ${formatMm(finishingBlocked.shortfallMm)} mm)`,
      reason: `Blocked by finishing equipment: ${finishingBlocked.name} (short by ${formatMm(finishingBlocked.shortfallMm)} mm on ${finishingBlocked.limitLabel}).`,
    };
  }
  if (fitting.some((printer) => printer.inHouse)) {
    return { status: "fits in-house", reason: "Fits an in-service in-house printer." };
  }
  if (fitting.length > 0) {
    return {
      status: "fits outsourced only",
      reason: "Fits an in-service outsourced print partner only.",
    };
  }
  const worst =
    [...printers].sort((left, right) => left.shortfallMm - right.shortfallMm)[0] ?? null;
  if (!worst) {
    return {
      status: "does not fit (no in-service printer)",
      reason: "No in-service printer is configured.",
    };
  }
  const status = `does not fit (by ${formatMm(worst.shortfallMm)} mm on ${worst.name})`;
  return { status, reason: status };
}

export function evaluateUnitPrintability(unit: PrintUnit, rules: ProductRules): UnitPrintability {
  const inServicePrinters = rules.equipment.filter(
    (entry) => entry.status === "in_service" && !isFinishing(entry.kind),
  );
  const printers = inServicePrinters.map((printer) => fitPrintUnitOnPrinter(unit, printer));
  const fittingPrinters = printers.filter((printer) => printer.fits);
  const finishing = rules.equipment
    .filter((entry) => entry.status === "in_service" && isFinishing(entry.kind))
    .map((equipment) => {
      const requirement = finishingRequirement(unit, equipment);
      return {
        key: equipment.key,
        name: equipment.name,
        kind: equipment.kind,
        checked: requirement.checked,
        fits: requirement.shortfallMm <= 0.001,
        shortfallMm: requirement.shortfallMm,
        limitLabel: requirement.limitLabel,
      } satisfies FinishingFit;
    });
  const blockers = finishing
    .filter((entry) => entry.checked && !entry.fits)
    .sort((left, right) => right.shortfallMm - left.shortfallMm);
  const finishingBlocked = blockers[0]
    ? {
        key: blockers[0].key,
        name: blockers[0].name,
        shortfallMm: blockers[0].shortfallMm,
        limitLabel: blockers[0].limitLabel,
      }
    : null;
  const { status, reason } = statusFromFits(finishingBlocked, printers, fittingPrinters);
  const recommended = finishingBlocked ? null : recommendedPrinter(printers, rules.equipment);

  return {
    unit,
    printers,
    fittingPrinters,
    recommendedPrinter: recommended,
    finishing,
    finishingBlocked,
    status,
    printable: !finishingBlocked && fittingPrinters.length > 0,
    inHouse: !finishingBlocked && fittingPrinters.some((printer) => printer.inHouse),
    reason,
  };
}

export function evaluateCombination(
  size: SizeRule,
  bindingKey: BindingKey,
  coverKey: CoverKey,
  rules: ProductRules,
): PrintabilityResult {
  const binding = getBinding(bindingKey, rules);
  const coverRule = getCover(coverKey, rules);
  const interior = evaluateUnitPrintability(interiorUnitForSize(size, bindingKey, rules), rules);
  const coverResult = evaluateUnitPrintability(coverUnitForSize(size, bindingKey, rules), rules);
  const applicable =
    size.enabled &&
    size.allowedBindings.includes(bindingKey) &&
    coverRule.allowedBindings.includes(bindingKey);
  const printable = applicable && interior.printable && coverResult.printable;
  const inHouse = applicable && interior.inHouse && coverResult.inHouse;
  const recommendedPrinter = coverResult.recommendedPrinter
    ? { ...coverResult.recommendedPrinter }
    : interior.recommendedPrinter
      ? { ...interior.recommendedPrinter }
      : null;
  const status = !applicable
    ? "does not fit (combination unavailable)"
    : interior.printable && coverResult.printable
      ? interior.inHouse || coverResult.inHouse
        ? "fits in-house"
        : "fits outsourced only"
      : !interior.printable
        ? interior.status
        : coverResult.status;
  const reason = !applicable
    ? `${size.label} is not offered with ${binding.label} and ${coverRule.label}.`
    : !interior.printable
      ? `${size.label} with ${binding.label} — interior: ${interior.status}${!coverResult.printable ? `; cover: ${coverResult.status}` : ""}`
      : !coverResult.printable
        ? `${size.label} with ${binding.label} — cover: ${coverResult.status}`
        : `${size.label} with ${binding.label}: ${interior.status} for interior and ${coverResult.status} for cover.`;

  return {
    sizeKey: size.key,
    bindingKey,
    coverKey,
    applicable,
    sizeLabel: size.label,
    bindingLabel: binding.label,
    coverLabel: coverRule.label,
    interior,
    cover: coverResult,
    printable,
    inHouse,
    recommendedPrinter,
    interiorPrinter: interior.recommendedPrinter,
    coverPrinter: coverResult.recommendedPrinter,
    status,
    reason,
    productionSnapshot: {
      sizeKey: size.key,
      bindingKey,
      coverKey,
      interior: {
        printerKey: interior.recommendedPrinter?.key ?? null,
        printerName: interior.recommendedPrinter?.name ?? null,
        status: interior.status,
      },
      cover: {
        printerKey: coverResult.recommendedPrinter?.key ?? null,
        printerName: coverResult.recommendedPrinter?.name ?? null,
        status: coverResult.status,
      },
      recommendedPrinterKey: recommendedPrinter?.key ?? null,
      recommendedPrinterName: recommendedPrinter?.name ?? null,
    },
  };
}

/** Pure matrix: every catalog size × binding × cover with no hard-coded sizes or printers. */
export function computePrintabilityMatrix(rules: ProductRules): PrintabilityMatrix {
  const matrix: PrintabilityMatrix = {};
  for (const size of [...rules.sizes].sort((left, right) => left.sortOrder - right.sortOrder)) {
    for (const bindingKey of bindingKeys) {
      for (const coverKey of coverKeys) {
        if (!rules.bindings.some((binding) => binding.key === bindingKey)) continue;
        if (!rules.covers.some((cover) => cover.key === coverKey)) continue;
        const result = evaluateCombination(size, bindingKey, coverKey, rules);
        matrix[matrixKey(size.key, bindingKey, coverKey)] = result;
      }
    }
  }
  return matrix;
}

export function printabilityForConfig(
  config: { size: string; binding: BindingKey; cover: CoverKey },
  rules: ProductRules,
): PrintabilityResult {
  return evaluateCombination(getSize(config.size, rules), config.binding, config.cover, rules);
}

export function minPagesForSizeBinding(
  sizeKey: string,
  bindingKey: BindingKey,
  rules: ProductRules,
): number {
  const size = getSize(sizeKey, rules);
  return effectivePageLimits(size, getBinding(bindingKey, rules)).minPages;
}

/** Customer-facing explanation: never includes printer or finishing details. */
export function publicUnavailableReason(result: PrintabilityResult): string {
  if (!result.applicable) {
    return "This combination isn't offered. Choose another size, binding or cover.";
  }
  return "This size isn't available with the selected binding yet. Choose another option.";
}
