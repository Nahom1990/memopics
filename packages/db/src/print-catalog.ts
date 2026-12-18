import {
  seedBindings,
  seedCovers,
  seedEquipment,
  seedProductRules,
  seedSizeRules,
  type AspectClass,
  type BindingKey,
  type CoverKey,
  type EquipmentRule,
  type ProductRules,
  type SizeRule,
} from "@photobook/projects";
import { asc, eq, sql } from "drizzle-orm";

import type { Database } from "./client";
import { printCombinations, printEquipment, printSizes } from "./schema";

export interface CatalogSizeRow extends SizeRule {
  id?: string;
}

export interface CatalogEquipmentRow extends EquipmentRule {
  id?: string;
}

export interface PrintCombinationRecord {
  sizeKey: string;
  bindingKey: BindingKey;
  coverKey: CoverKey;
  enabled: boolean;
}

function asStringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === "string")
    : [];
}

function asNumberRecord(value: unknown): Record<string, number> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).filter(
      (entry): entry is [string, number] =>
        typeof entry[1] === "number" && Number.isFinite(entry[1]),
    ),
  );
}

export function sizeRowToRule(row: typeof printSizes.$inferSelect): SizeRule {
  return {
    key: row.key,
    label: row.label,
    displayName: row.displayName,
    trimWidthMm: row.trimWidthMm,
    trimHeightMm: row.trimHeightMm,
    orientation: row.orientation as SizeRule["orientation"],
    aspectClass: row.aspectClass as AspectClass,
    sortOrder: row.sortOrder,
    marketingLabel: row.marketingLabel,
    enabled: row.enabled,
    bleedMm: row.bleedMm,
    safeMm: row.safeMm,
    gutterMm: row.gutterMm,
    gutterSafeMm: asNumberRecord(row.gutterSafeMm),
    allowedBindings: asStringArray(row.allowedBindings) as BindingKey[],
    bindingLimits: row.bindingLimits as SizeRule["bindingLimits"],
    spineWidthMmByBinding: asNumberRecord(row.spineWidthMmByBinding),
    coverTurnInMm: row.coverTurnInMm,
    boardOverhangMm: row.boardOverhangMm,
    priceFactor: row.priceFactor,
  };
}

export function equipmentRowToRule(row: typeof printEquipment.$inferSelect): EquipmentRule {
  return {
    key: row.key,
    name: row.name,
    kind: row.kind as EquipmentRule["kind"],
    status: row.status as EquipmentRule["status"],
    maxWidthMm: row.maxWidthMm,
    maxHeightMm: row.maxHeightMm,
    minWidthMm: row.minWidthMm,
    minHeightMm: row.minHeightMm,
    marginMm: row.marginMm,
    borderless: row.borderless,
    rotationAllowed: row.rotationAllowed,
    duplex: row.duplex,
    paperMinGsm: row.paperMinGsm,
    paperMaxGsm: row.paperMaxGsm,
    notes: row.notes,
    costFactor: row.costFactor,
    sortOrder: row.sortOrder,
  };
}

export async function readPrintCatalog(db: Database): Promise<{
  sizes: SizeRule[];
  equipment: EquipmentRule[];
  combinations: PrintCombinationRecord[];
}> {
  const [sizeRows, equipmentRows, combinationRows] = await Promise.all([
    db.select().from(printSizes).orderBy(asc(printSizes.sortOrder), asc(printSizes.key)),
    db
      .select()
      .from(printEquipment)
      .orderBy(asc(printEquipment.sortOrder), asc(printEquipment.key)),
    db.select().from(printCombinations),
  ]);
  return {
    sizes: sizeRows.map(sizeRowToRule),
    equipment: equipmentRows.map(equipmentRowToRule),
    combinations: combinationRows.map((row) => ({
      sizeKey: row.sizeKey,
      bindingKey: row.bindingKey as BindingKey,
      coverKey: row.coverKey as CoverKey,
      enabled: row.enabled,
    })),
  };
}

/** Loads active product rules from the database; falls back to seed only if tables are empty. */
export async function loadProductRules(db: Database): Promise<ProductRules> {
  const catalog = await readPrintCatalog(db);
  return {
    ...seedProductRules,
    sizes: catalog.sizes.length > 0 ? catalog.sizes : seedProductRules.sizes,
    equipment: catalog.equipment.length > 0 ? catalog.equipment : seedProductRules.equipment,
  };
}

export async function seedPrintCatalog(db: Database): Promise<void> {
  await db.transaction(async (tx) => {
    for (const size of seedSizeRules) {
      await tx
        .insert(printSizes)
        .values({
          key: size.key,
          label: size.label,
          displayName: size.displayName,
          trimWidthMm: size.trimWidthMm,
          trimHeightMm: size.trimHeightMm,
          orientation: size.orientation,
          aspectClass: size.aspectClass,
          sortOrder: size.sortOrder,
          marketingLabel: size.marketingLabel,
          enabled: size.enabled,
          bleedMm: size.bleedMm,
          safeMm: size.safeMm,
          gutterMm: size.gutterMm,
          gutterSafeMm: size.gutterSafeMm,
          allowedBindings: size.allowedBindings,
          bindingLimits: size.bindingLimits,
          spineWidthMmByBinding: size.spineWidthMmByBinding,
          coverTurnInMm: size.coverTurnInMm,
          boardOverhangMm: size.boardOverhangMm,
          priceFactor: size.priceFactor,
        })
        .onConflictDoNothing({ target: printSizes.key });
    }
    for (const equipment of seedEquipment) {
      await tx
        .insert(printEquipment)
        .values({
          key: equipment.key,
          name: equipment.name,
          kind: equipment.kind,
          status: equipment.status,
          maxWidthMm: equipment.maxWidthMm,
          maxHeightMm: equipment.maxHeightMm,
          minWidthMm: equipment.minWidthMm,
          minHeightMm: equipment.minHeightMm,
          marginMm: equipment.marginMm,
          borderless: equipment.borderless,
          rotationAllowed: equipment.rotationAllowed,
          duplex: equipment.duplex,
          paperMinGsm: equipment.paperMinGsm,
          paperMaxGsm: equipment.paperMaxGsm,
          notes: equipment.notes,
          costFactor: equipment.costFactor,
          sortOrder: equipment.sortOrder,
        })
        .onConflictDoNothing({ target: printEquipment.key });
    }
  });
  const rules = await loadProductRules(db);
  await ensureCombinationRows(db, rules, "seed");
}

/**
 * Creates missing matrix switch rows. Existing switch values are never changed,
 * and combinations newly made printable are inserted disabled so an admin must
 * explicitly enable them.
 */
export async function ensureCombinationRows(
  db: Database,
  rules: ProductRules,
  mode: "seed" | "none" = "none",
): Promise<void> {
  // Lazy import avoids a package cycle at module initialization.
  const { computePrintabilityMatrix } = await import("@photobook/document");
  const matrix = computePrintabilityMatrix(rules);
  const existing = await db
    .select({
      sizeKey: printCombinations.sizeKey,
      bindingKey: printCombinations.bindingKey,
      coverKey: printCombinations.coverKey,
    })
    .from(printCombinations);
  const seen = new Set(existing.map((row) => `${row.sizeKey}|${row.bindingKey}|${row.coverKey}`));
  const values = Object.values(matrix)
    .filter((result) => result.applicable)
    .filter((result) => !seen.has(`${result.sizeKey}|${result.bindingKey}|${result.coverKey}`))
    .map((result) => ({
      sizeKey: result.sizeKey,
      bindingKey: result.bindingKey,
      coverKey: result.coverKey,
      enabled: mode === "seed" ? result.printable : false,
    }));
  if (values.length === 0) return;
  await db.insert(printCombinations).values(values).onConflictDoNothing();
}

export async function setCombinationEnabled(
  db: Database,
  input: {
    sizeKey: string;
    bindingKey: BindingKey;
    coverKey: CoverKey;
    enabled: boolean;
    updatedBy?: string | null;
  },
): Promise<boolean> {
  const [row] = await db
    .insert(printCombinations)
    .values({
      sizeKey: input.sizeKey,
      bindingKey: input.bindingKey,
      coverKey: input.coverKey,
      enabled: input.enabled,
      updatedBy: input.updatedBy ?? null,
    })
    .onConflictDoUpdate({
      target: [printCombinations.sizeKey, printCombinations.bindingKey, printCombinations.coverKey],
      set: {
        enabled: input.enabled,
        updatedBy: input.updatedBy ?? null,
        updatedAt: new Date(),
      },
    })
    .returning({ enabled: printCombinations.enabled });
  return row?.enabled ?? input.enabled;
}

export async function deletePrintEquipment(db: Database, id: string): Promise<boolean> {
  const result = await db.delete(printEquipment).where(eq(printEquipment.id, id)).returning({
    id: printEquipment.id,
  });
  return result.length > 0;
}

export function normaliseSizeForDb(input: Partial<SizeRule>): void {
  void input;
  void sql;
}

export const printCatalogSeeds = { seedBindings, seedCovers };
