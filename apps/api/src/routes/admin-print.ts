import type { Database } from "@photobook/db";
import {
  ensureCombinationRows,
  equipmentRowToRule,
  deletePrintEquipment,
  setCombinationEnabled,
  sizeRowToRule,
} from "@photobook/db/print-catalog";
import { printEquipment, printSizes } from "@photobook/db/schema";
import { computePrintabilityMatrix, matrixKey } from "@photobook/document";
import {
  bindingKeys,
  coverKeys,
  equipmentRuleSchema,
  sizeRuleSchema,
  type EquipmentRule,
  type ProductRules,
  type SizeRule,
} from "@photobook/projects";
import { asc, eq } from "drizzle-orm";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";

import { assertSameOrigin, resolvePrivilegedSession, writeAudit } from "../lib/admin-security";
import { HttpError, requireDatabase } from "../lib/http";
import { loadPrintOfferState } from "../lib/print-offers";
import { problemResponses } from "../schemas";

const sizeParamsSchema = z.object({ id: z.string().uuid() });
const equipmentParamsSchema = z.object({ id: z.string().uuid() });

const sizeCreateSchema = sizeRuleSchema.partial().extend({
  key: z
    .string()
    .min(1)
    .max(64)
    .regex(/^[a-z0-9][a-z0-9-]*$/, "Use a lowercase key with letters, numbers and hyphens.")
    .transform((value) => value.trim()),
  label: z.string().min(1).max(120),
  trimWidthMm: z.number().positive().max(4000),
  trimHeightMm: z.number().positive().max(4000),
});
const sizeUpdateSchema = sizeRuleSchema.omit({ key: true }).partial();

const equipmentInputSchema = equipmentRuleSchema.partial().extend({
  name: z.string().min(1).max(120),
  kind: z.enum([
    "sheet-fed",
    "roll-fed",
    "outsourced",
    "guillotine",
    "laminator",
    "book-press",
    "wire-o-binder",
    "case-maker",
  ]),
});

const combinationBodySchema = z.object({
  sizeKey: z.string().min(1).max(64),
  bindingKey: z.enum(bindingKeys),
  coverKey: z.enum(coverKeys),
  enabled: z.boolean(),
});

function defaultSize(input: z.infer<typeof sizeCreateSchema>): SizeRule {
  const width = input.trimWidthMm;
  const height = input.trimHeightMm;
  const orientation =
    input.orientation ?? (width === height ? "square" : width > height ? "landscape" : "portrait");
  const ratio = width / height;
  const aspectClass =
    input.aspectClass ??
    (orientation === "square"
      ? "square"
      : ratio > 1.25
        ? "landscape-wide"
        : orientation === "landscape"
          ? "landscape-standard"
          : ratio < 0.67
            ? "portrait-tall"
            : "portrait-standard");
  const allowedBindings = input.allowedBindings ?? [...bindingKeys];
  const bindingLimits =
    input.bindingLimits ??
    Object.fromEntries(
      allowedBindings.map((binding) => [
        binding,
        {
          minPages: binding === "hardcover" ? 24 : 20,
          maxPages: binding === "hardcover" ? 200 : 120,
          pageStep: binding === "wireo" ? 1 : 2,
        },
      ]),
    );
  return {
    key: input.key,
    label: input.label,
    displayName: input.displayName ?? input.label,
    trimWidthMm: width,
    trimHeightMm: height,
    orientation,
    aspectClass,
    sortOrder: input.sortOrder ?? 0,
    marketingLabel: input.marketingLabel ?? input.label,
    enabled: input.enabled ?? false,
    bleedMm: input.bleedMm ?? 3,
    safeMm: input.safeMm ?? 5,
    gutterMm: input.gutterMm ?? 10,
    gutterSafeMm:
      input.gutterSafeMm ?? Object.fromEntries(allowedBindings.map((binding) => [binding, 10])),
    allowedBindings,
    bindingLimits,
    spineWidthMmByBinding: input.spineWidthMmByBinding ?? { layflat: 10, hardcover: 10, wireo: 0 },
    coverTurnInMm: input.coverTurnInMm ?? 18,
    boardOverhangMm: input.boardOverhangMm ?? 18,
    priceFactor: input.priceFactor ?? 1,
  };
}

function defaultEquipment(
  input: z.infer<typeof equipmentInputSchema>,
  key?: string,
): EquipmentRule {
  const name = input.name;
  return {
    key:
      input.key ??
      key ??
      name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "")
        .slice(0, 80),
    name,
    kind: input.kind,
    status: input.status ?? "planned",
    maxWidthMm: input.maxWidthMm ?? null,
    maxHeightMm: input.maxHeightMm ?? null,
    minWidthMm: input.minWidthMm ?? null,
    minHeightMm: input.minHeightMm ?? null,
    marginMm: input.marginMm ?? 0,
    borderless: input.borderless ?? false,
    rotationAllowed: input.rotationAllowed ?? true,
    duplex: input.duplex ?? false,
    paperMinGsm: input.paperMinGsm ?? null,
    paperMaxGsm: input.paperMaxGsm ?? null,
    notes: input.notes ?? "",
    costFactor: input.costFactor ?? 1,
    sortOrder: input.sortOrder ?? 0,
  };
}

function equipmentDbValues(rule: EquipmentRule) {
  return {
    key: rule.key,
    name: rule.name,
    kind: rule.kind,
    status: rule.status,
    maxWidthMm: rule.maxWidthMm,
    maxHeightMm: rule.maxHeightMm,
    minWidthMm: rule.minWidthMm,
    minHeightMm: rule.minHeightMm,
    marginMm: rule.marginMm,
    borderless: rule.borderless,
    rotationAllowed: rule.rotationAllowed,
    duplex: rule.duplex,
    paperMinGsm: rule.paperMinGsm,
    paperMaxGsm: rule.paperMaxGsm,
    notes: rule.notes,
    costFactor: rule.costFactor,
    sortOrder: rule.sortOrder,
    updatedAt: new Date(),
  };
}

function sizeDbValues(rule: SizeRule) {
  return {
    label: rule.label,
    displayName: rule.displayName,
    trimWidthMm: rule.trimWidthMm,
    trimHeightMm: rule.trimHeightMm,
    orientation: rule.orientation,
    aspectClass: rule.aspectClass,
    sortOrder: rule.sortOrder,
    marketingLabel: rule.marketingLabel,
    enabled: rule.enabled,
    bleedMm: rule.bleedMm,
    safeMm: rule.safeMm,
    gutterMm: rule.gutterMm,
    gutterSafeMm: rule.gutterSafeMm,
    allowedBindings: rule.allowedBindings,
    bindingLimits: rule.bindingLimits,
    spineWidthMmByBinding: rule.spineWidthMmByBinding,
    coverTurnInMm: rule.coverTurnInMm,
    boardOverhangMm: rule.boardOverhangMm,
    priceFactor: rule.priceFactor,
    updatedAt: new Date(),
  };
}

export async function printAdminSnapshot(db: Database) {
  const state = await loadPrintOfferState(db);
  const matrix = computePrintabilityMatrix(state.rules);
  const comboMap = new Map(
    state.combinations.map((entry) => [
      matrixKey(entry.sizeKey, entry.bindingKey, entry.coverKey),
      entry.enabled,
    ]),
  );
  const combinations = Object.entries(matrix)
    .filter(([, result]) => result.applicable)
    .map(([key, result]) => ({
      ...result,
      enabled: comboMap.get(key) ?? false,
      newlyPossible: result.printable && !(comboMap.get(key) ?? false),
    }));
  const sizeRows = await db.select().from(printSizes).orderBy(asc(printSizes.sortOrder));
  const equipmentRows = await db
    .select()
    .from(printEquipment)
    .orderBy(asc(printEquipment.sortOrder));
  return {
    sizes: sizeRows.map((row) => ({ id: row.id, ...sizeRowToRule(row) })),
    equipment: equipmentRows.map((row) => ({ id: row.id, ...equipmentRowToRule(row) })),
    combinations,
    newlyPossible: combinations.filter((entry) => entry.newlyPossible),
  };
}

function matrixReasons(rules: ProductRules, matrix: ReturnType<typeof computePrintabilityMatrix>) {
  void rules;
  return Object.values(matrix)
    .filter((entry) => entry.applicable)
    .map((entry) => ({
      key: matrixKey(entry.sizeKey, entry.bindingKey, entry.coverKey),
      printable: entry.printable,
      status: entry.status,
    }));
}

async function previewEquipmentUnlock(db: Database, candidate: EquipmentRule) {
  const state = await loadPrintOfferState(db);
  const current = computePrintabilityMatrix(state.rules);
  const nextRules: ProductRules = {
    ...state.rules,
    equipment: [...state.rules.equipment.filter((entry) => entry.key !== candidate.key), candidate],
  };
  const next = computePrintabilityMatrix(nextRules);
  const newlyPrintable = Object.values(next)
    .filter(
      (entry) =>
        entry.applicable &&
        entry.printable &&
        !current[matrixKey(entry.sizeKey, entry.bindingKey, entry.coverKey)]?.printable,
    )
    .map((entry) => ({
      sizeKey: entry.sizeKey,
      bindingKey: entry.bindingKey,
      coverKey: entry.coverKey,
      sizeLabel: entry.sizeLabel,
      bindingLabel: entry.bindingLabel,
      coverLabel: entry.coverLabel,
      status: entry.status,
    }));
  return { newlyPrintable, newlyBlocked: [] as typeof newlyPrintable };
}

export const adminPrintRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    "/print/catalog",
    {
      schema: {
        tags: ["admin"],
        summary: "Read size catalog, equipment registry and printability matrix",
        response: { 200: z.record(z.string(), z.unknown()), ...problemResponses },
      },
    },
    async (request, reply) => {
      void reply;
      const db = requireDatabase(app);
      await resolvePrivilegedSession(request, db);
      reply.header("cache-control", "no-store");
      return (await printAdminSnapshot(db)) as unknown as Record<string, unknown>;
    },
  );

  app.get(
    "/print/matrix",
    {
      schema: {
        tags: ["admin"],
        summary: "Recomputed printability matrix for all sizes, bindings and covers",
        response: { 200: z.record(z.string(), z.unknown()), ...problemResponses },
      },
    },
    async (request, reply) => {
      void reply;
      const db = requireDatabase(app);
      await resolvePrivilegedSession(request, db);
      const state = await loadPrintOfferState(db);
      const matrix = computePrintabilityMatrix(state.rules);
      reply.header("cache-control", "no-store");
      return {
        matrix: matrixReasons(state.rules, matrix),
        full: matrix,
        combinations: state.combinations,
        newlyPossible: Object.values(matrix).filter(
          (entry) =>
            entry.applicable &&
            entry.printable &&
            !state.combinations.find(
              (combo) =>
                combo.sizeKey === entry.sizeKey &&
                combo.bindingKey === entry.bindingKey &&
                combo.coverKey === entry.coverKey,
            )?.enabled,
        ),
      } as unknown as Record<string, unknown>;
    },
  );

  app.post(
    "/print/sizes",
    {
      schema: {
        tags: ["admin"],
        summary: "Add a book size to the catalog",
        body: sizeCreateSchema,
        response: { 201: z.record(z.string(), z.unknown()), ...problemResponses },
      },
    },
    async (request, reply) => {
      void reply;
      const db = requireDatabase(app);
      assertSameOrigin(request);
      const staff = await resolvePrivilegedSession(request, db);
      const rule = defaultSize(request.body);
      const [existing] = await db
        .select({ id: printSizes.id })
        .from(printSizes)
        .where(eq(printSizes.key, rule.key))
        .limit(1);
      if (existing) throw new HttpError(409, "A size with that key already exists.");
      const [row] = await db
        .insert(printSizes)
        .values({
          key: rule.key,
          ...sizeDbValues(rule),
          createdAt: new Date(),
        })
        .returning();
      if (!row) throw new HttpError(500, "Failed to add the size.");
      const state = await loadPrintOfferState(db);
      await ensureCombinationRows(db, state.rules, "none");
      await writeAudit(db, {
        actorUserId: staff.userId,
        action: "print.size.create",
        entityType: "print_size",
        entityId: row.id,
        requestId: request.id,
        after: row,
      });
      reply.status(201);
      return (await printAdminSnapshot(db)) as unknown as Record<string, unknown>;
    },
  );

  app.patch(
    "/print/sizes/:id",
    {
      schema: {
        tags: ["admin"],
        summary: "Edit, enable, disable or reorder a catalog size",
        params: sizeParamsSchema,
        body: sizeUpdateSchema,
        response: { 200: z.record(z.string(), z.unknown()), ...problemResponses },
      },
    },
    async (request, reply) => {
      void reply;
      const db = requireDatabase(app);
      assertSameOrigin(request);
      const staff = await resolvePrivilegedSession(request, db);
      const [beforeRow] = await db
        .select()
        .from(printSizes)
        .where(eq(printSizes.id, request.params.id))
        .limit(1);
      if (!beforeRow) throw new HttpError(404, "Size not found.");
      const before = sizeRowToRule(beforeRow);
      const merged = { ...before, ...request.body };
      const parsed = sizeRuleSchema.safeParse(merged);
      if (!parsed.success) {
        throw new HttpError(
          400,
          parsed.error.issues
            .map((issue) => `${issue.path.join(".") || "size"}: ${issue.message}`)
            .join("; "),
        );
      }
      const [row] = await db
        .update(printSizes)
        .set(sizeDbValues(parsed.data))
        .where(eq(printSizes.id, request.params.id))
        .returning();
      if (!row) throw new HttpError(404, "Size not found.");
      const state = await loadPrintOfferState(db);
      await ensureCombinationRows(db, state.rules, "none");
      await writeAudit(db, {
        actorUserId: staff.userId,
        action: "print.size.update",
        entityType: "print_size",
        entityId: row.id,
        requestId: request.id,
        before: beforeRow,
        after: row,
      });
      return (await printAdminSnapshot(db)) as unknown as Record<string, unknown>;
    },
  );

  app.post(
    "/print/equipment/preview",
    {
      schema: {
        tags: ["admin"],
        summary: "What would this printer or finishing equipment unlock?",
        body: equipmentInputSchema,
        response: { 200: z.record(z.string(), z.unknown()), ...problemResponses },
      },
    },
    async (request, reply) => {
      void reply;
      const db = requireDatabase(app);
      await resolvePrivilegedSession(request, db);
      reply.header("cache-control", "no-store");
      const candidate = equipmentRuleSchema.parse(defaultEquipment(request.body));
      return (await previewEquipmentUnlock(db, candidate)) as unknown as Record<string, unknown>;
    },
  );

  app.get(
    "/print/equipment/:id/unlock-preview",
    {
      schema: {
        tags: ["admin"],
        summary: "Preview what an existing equipment row would unlock",
        params: equipmentParamsSchema,
        response: { 200: z.record(z.string(), z.unknown()), ...problemResponses },
      },
    },
    async (request, reply) => {
      void reply;
      const db = requireDatabase(app);
      await resolvePrivilegedSession(request, db);
      const [row] = await db
        .select()
        .from(printEquipment)
        .where(eq(printEquipment.id, request.params.id))
        .limit(1);
      if (!row) throw new HttpError(404, "Equipment not found.");
      reply.header("cache-control", "no-store");
      return (await previewEquipmentUnlock(db, equipmentRowToRule(row))) as unknown as Record<
        string,
        unknown
      >;
    },
  );

  app.post(
    "/print/equipment",
    {
      schema: {
        tags: ["admin"],
        summary: "Add a printer or finishing equipment row",
        body: equipmentInputSchema,
        response: { 201: z.record(z.string(), z.unknown()), ...problemResponses },
      },
    },
    async (request, reply) => {
      void reply;
      const db = requireDatabase(app);
      assertSameOrigin(request);
      const staff = await resolvePrivilegedSession(request, db);
      const candidate = equipmentRuleSchema.parse(defaultEquipment(request.body));
      const [existing] = await db
        .select({ id: printEquipment.id })
        .from(printEquipment)
        .where(eq(printEquipment.key, candidate.key))
        .limit(1);
      if (existing) throw new HttpError(409, "Equipment with that key already exists.");
      const beforePreview = await previewEquipmentUnlock(db, candidate);
      const [row] = await db
        .insert(printEquipment)
        .values({ ...equipmentDbValues(candidate), createdAt: new Date() })
        .returning();
      if (!row) throw new HttpError(500, "Failed to add equipment.");
      const state = await loadPrintOfferState(db);
      await ensureCombinationRows(db, state.rules, "none");
      await writeAudit(db, {
        actorUserId: staff.userId,
        action: "print.equipment.create",
        entityType: "print_equipment",
        entityId: row.id,
        requestId: request.id,
        after: row,
        metadata: { unlocked: beforePreview.newlyPrintable.length },
      });
      reply.status(201);
      return (await printAdminSnapshot(db)) as unknown as Record<string, unknown>;
    },
  );

  app.patch(
    "/print/equipment/:id",
    {
      schema: {
        tags: ["admin"],
        summary: "Edit, enable, retire or re-limit a printer or finishing device",
        params: equipmentParamsSchema,
        body: equipmentInputSchema.partial(),
        response: { 200: z.record(z.string(), z.unknown()), ...problemResponses },
      },
    },
    async (request, reply) => {
      void reply;
      const db = requireDatabase(app);
      assertSameOrigin(request);
      const staff = await resolvePrivilegedSession(request, db);
      const [beforeRow] = await db
        .select()
        .from(printEquipment)
        .where(eq(printEquipment.id, request.params.id))
        .limit(1);
      if (!beforeRow) throw new HttpError(404, "Equipment not found.");
      const before = equipmentRowToRule(beforeRow);
      const parsed = equipmentRuleSchema.safeParse({ ...before, ...request.body });
      if (!parsed.success) {
        throw new HttpError(
          400,
          parsed.error.issues
            .map((issue) => `${issue.path.join(".") || "equipment"}: ${issue.message}`)
            .join("; "),
        );
      }
      const preview = await previewEquipmentUnlock(db, parsed.data);
      const [row] = await db
        .update(printEquipment)
        .set(equipmentDbValues(parsed.data))
        .where(eq(printEquipment.id, request.params.id))
        .returning();
      if (!row) throw new HttpError(404, "Equipment not found.");
      const state = await loadPrintOfferState(db);
      await ensureCombinationRows(db, state.rules, "none");
      await writeAudit(db, {
        actorUserId: staff.userId,
        action: "print.equipment.update",
        entityType: "print_equipment",
        entityId: row.id,
        requestId: request.id,
        before: beforeRow,
        after: row,
        metadata: { unlocked: preview.newlyPrintable.length },
      });
      return {
        ...((await printAdminSnapshot(db)) as unknown as Record<string, unknown>),
        unlocked: preview.newlyPrintable,
      };
    },
  );

  app.delete(
    "/print/equipment/:id",
    {
      schema: {
        tags: ["admin"],
        summary: "Remove an equipment row",
        params: equipmentParamsSchema,
        response: { 200: z.record(z.string(), z.unknown()), ...problemResponses },
      },
    },
    async (request, reply) => {
      void reply;
      const db = requireDatabase(app);
      assertSameOrigin(request);
      const staff = await resolvePrivilegedSession(request, db);
      const [beforeRow] = await db
        .select()
        .from(printEquipment)
        .where(eq(printEquipment.id, request.params.id))
        .limit(1);
      if (!beforeRow) throw new HttpError(404, "Equipment not found.");
      const removed = await deletePrintEquipment(db, request.params.id);
      if (!removed) throw new HttpError(404, "Equipment not found.");
      await loadPrintOfferState(db);
      await writeAudit(db, {
        actorUserId: staff.userId,
        action: "print.equipment.delete",
        entityType: "print_equipment",
        entityId: request.params.id,
        requestId: request.id,
        before: beforeRow,
      });
      return (await printAdminSnapshot(db)) as unknown as Record<string, unknown>;
    },
  );

  app.patch(
    "/print/combinations",
    {
      schema: {
        tags: ["admin"],
        summary: "Enable or disable an orderable size × binding × cover combination",
        body: combinationBodySchema,
        response: { 200: z.record(z.string(), z.unknown()), ...problemResponses },
      },
    },
    async (request, reply) => {
      void reply;
      const db = requireDatabase(app);
      assertSameOrigin(request);
      const staff = await resolvePrivilegedSession(request, db);
      await setCombinationEnabled(db, {
        ...request.body,
        updatedBy: staff.userId,
      });
      await writeAudit(db, {
        actorUserId: staff.userId,
        action: "print.combination.update",
        entityType: "print_combination",
        entityId: `${request.body.sizeKey}|${request.body.bindingKey}|${request.body.coverKey}`,
        requestId: request.id,
        after: request.body,
      });
      return (await printAdminSnapshot(db)) as unknown as Record<string, unknown>;
    },
  );
};
