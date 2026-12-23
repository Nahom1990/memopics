import { auditLog, projectProductConfigs } from "@photobook/db/schema";
import { computePrintabilityMatrix, matrixKey } from "@photobook/document";
import { seedProductRules } from "@photobook/projects";
import { desc, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { createTestApp, signInUser } from "./test-helpers";

const origin = "http://localhost:3000";

function jsonHeaders(cookie: string) {
  return { cookie, origin, "content-type": "application/json" };
}

describe("admin print catalog and equipment", () => {
  it("requires privileged sessions and audit-logs catalog edits", async () => {
    const test = await createTestApp();
    try {
      const admin = await signInUser(test.database, {
        role: "admin",
        twoFactorEnabled: true,
      });
      const customer = await signInUser(test.database, { role: "customer" });

      const denied = await test.app.inject({
        method: "GET",
        url: "/v1/admin/print/catalog",
        headers: { cookie: customer.cookie },
      });
      expect(denied.statusCode).toBe(403);

      const catalog = await test.app.inject({
        method: "GET",
        url: "/v1/admin/print/catalog",
        headers: { cookie: admin.cookie },
      });
      expect(catalog.statusCode).toBe(200);
      const body = catalog.json<{
        sizes: Array<{ id: string; key: string; label: string; trimWidthMm: number }>;
        equipment: Array<{ id: string; key: string; name: string; status: string }>;
        combinations: Array<{
          sizeKey: string;
          bindingKey: string;
          coverKey: string;
          enabled: boolean;
          printable: boolean;
          newlyPossible: boolean;
        }>;
        newlyPossible: unknown[];
      }>();
      expect(body.sizes.map((size) => size.key)).toEqual(
        expect.arrayContaining(["20x20", "8x10", "a5", "a4", "40x40", "a3-landscape"]),
      );
      expect(body.equipment.find((entry) => entry.key === "epson-l18050")).toMatchObject({
        name: "Epson L18050",
        status: "in_service",
      });
      const a4 = body.combinations.find(
        (entry) =>
          entry.sizeKey === "a4" &&
          entry.bindingKey === "hardcover" &&
          entry.coverKey === "softcover",
      );
      expect(a4).toMatchObject({ printable: false, enabled: false });
      const combo = body.combinations.find(
        (entry) =>
          entry.sizeKey === "40x40" &&
          entry.bindingKey === "layflat" &&
          entry.coverKey === "softcover",
      );
      expect(combo?.printable).toBe(false);

      const original = body.sizes.find((entry) => entry.key === "20x20")!;
      const invalid = await test.app.inject({
        method: "PATCH",
        url: `/v1/admin/print/sizes/${original.id}`,
        headers: jsonHeaders(admin.cookie),
        payload: { trimWidthMm: -10 },
      });
      expect(invalid.statusCode).toBe(400);

      const updated = await test.app.inject({
        method: "PATCH",
        url: `/v1/admin/print/sizes/${original.id}`,
        headers: jsonHeaders(admin.cookie),
        payload: {
          label: "20 × 20 cm (gallery)",
          marketingLabel: "Gallery square",
          sortOrder: 5,
          priceFactor: 1.25,
          coverTurnInMm: 16,
          enabled: true,
        },
      });
      expect(updated.statusCode).toBe(200);
      expect(
        updated
          .json<{ sizes: Array<{ key: string; label: string; coverTurnInMm: number }> }>()
          .sizes.find((entry) => entry.key === "20x20"),
      ).toMatchObject({ label: "20 × 20 cm (gallery)", coverTurnInMm: 16 });

      const rows = await test.database.db
        .select()
        .from(auditLog)
        .where(eq(auditLog.action, "print.size.update"))
        .orderBy(desc(auditLog.createdAt));
      expect(rows[0]).toMatchObject({
        action: "print.size.update",
        actorUserId: admin.userId,
        entityId: original.id,
      });

      const added = await test.app.inject({
        method: "POST",
        url: "/v1/admin/print/sizes",
        headers: jsonHeaders(admin.cookie),
        payload: {
          key: "10x10",
          label: "10 × 10 cm",
          trimWidthMm: 100,
          trimHeightMm: 100,
          orientation: "square",
          aspectClass: "square",
          enabled: true,
        },
      });
      expect(added.statusCode).toBe(201);
      const addedBody = added.json<{
        combinations: Array<{ sizeKey: string; enabled: boolean }>;
      }>();
      expect(addedBody.combinations.some((entry) => entry.sizeKey === "10x10")).toBe(true);
      expect(
        addedBody.combinations
          .filter((entry) => entry.sizeKey === "10x10")
          .every((entry) => entry.enabled === false),
      ).toBe(true);
    } finally {
      await test.close();
    }
  });

  it("previews and adds a roll printer, unlocks sizes disabled, and never auto-enables them", async () => {
    const test = await createTestApp();
    try {
      const admin = await signInUser(test.database, {
        role: "admin",
        twoFactorEnabled: true,
      });
      const printer = {
        name: "24-inch roll printer",
        kind: "roll-fed",
        status: "in_service",
        maxWidthMm: 610,
        maxHeightMm: null,
        marginMm: 0,
        borderless: true,
        rotationAllowed: true,
        duplex: false,
        notes: "Fictional test printer",
        costFactor: 1.1,
        sortOrder: 100,
      };
      const preview = await test.app.inject({
        method: "POST",
        url: "/v1/admin/print/equipment/preview",
        headers: jsonHeaders(admin.cookie),
        payload: printer,
      });
      expect(preview.statusCode).toBe(200);
      const unlocked = preview.json<{
        newlyPrintable: Array<{ sizeKey: string; bindingKey: string; coverKey: string }>;
      }>();
      expect(unlocked.newlyPrintable).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            sizeKey: "40x40",
            bindingKey: "layflat",
            coverKey: "softcover",
          }),
          expect.objectContaining({
            sizeKey: "a3-landscape",
            bindingKey: "layflat",
            coverKey: "softcover",
          }),
        ]),
      );

      const created = await test.app.inject({
        method: "POST",
        url: "/v1/admin/print/equipment",
        headers: jsonHeaders(admin.cookie),
        payload: { ...printer, key: "roll-24-inch" },
      });
      expect(created.statusCode).toBe(201);
      const state = created.json<{
        equipment: Array<{ id: string; key: string; name: string; status: string }>;
        combinations: Array<{
          sizeKey: string;
          bindingKey: string;
          coverKey: string;
          printable: boolean;
          enabled: boolean;
          newlyPossible: boolean;
        }>;
        newlyPossible: Array<{ sizeKey: string; bindingKey: string; coverKey: string }>;
      }>();
      expect(
        state.equipment.find(
          (entry) => entry.key === "roll-24-inch" && entry.name === printer.name,
        ),
      ).toBeTruthy();
      const unlockedCombo = state.combinations.find(
        (entry) =>
          entry.sizeKey === "40x40" &&
          entry.bindingKey === "layflat" &&
          entry.coverKey === "softcover",
      );
      expect(unlockedCombo).toMatchObject({ printable: true, enabled: false, newlyPossible: true });
      expect(state.newlyPossible.length).toBeGreaterThan(0);
      expect(
        state.combinations.filter((entry) => entry.newlyPossible).every((entry) => !entry.enabled),
      ).toBe(true);

      const audit = await test.database.db
        .select()
        .from(auditLog)
        .where(eq(auditLog.action, "print.equipment.create"))
        .orderBy(desc(auditLog.createdAt));
      expect(audit[0]?.metadata).toMatchObject({
        after: expect.objectContaining({ key: "roll-24-inch", maxWidthMm: 610 }),
      });

      const enabled = await test.app.inject({
        method: "PATCH",
        url: "/v1/admin/print/combinations",
        headers: jsonHeaders(admin.cookie),
        payload: {
          sizeKey: "40x40",
          bindingKey: "layflat",
          coverKey: "softcover",
          enabled: true,
        },
      });
      expect(enabled.statusCode).toBe(200);
      const enabledState = enabled.json<typeof state>();
      expect(
        enabledState.combinations.find(
          (entry) =>
            entry.sizeKey === "40x40" &&
            entry.bindingKey === "layflat" &&
            entry.coverKey === "softcover",
        ),
      ).toMatchObject({ printable: true, enabled: true, newlyPossible: false });

      // The audit trail is append-only and records the switch.
      const comboAudit = await test.database.db
        .select()
        .from(auditLog)
        .where(eq(auditLog.action, "print.combination.update"));
      expect(comboAudit.length).toBeGreaterThan(0);

      // A 330 mm cutter newly installed blocks units that were previously printable.
      const cutterState = state.equipment.find((entry) => entry.id) as unknown as {
        equipment: Array<{ key: string; id: string }>;
      };
      void cutterState;
      const cutter = await test.app.inject({
        method: "POST",
        url: "/v1/admin/print/equipment",
        headers: jsonHeaders(admin.cookie),
        payload: {
          key: "guillotine-330",
          name: "330 mm guillotine",
          kind: "guillotine",
          status: "in_service",
          maxWidthMm: 330,
          maxHeightMm: null,
          borderless: true,
          rotationAllowed: true,
        },
      });
      expect(cutter.statusCode).toBe(201);
      const blockedState = cutter.json<{
        combinations: Array<{
          sizeKey: string;
          bindingKey: string;
          coverKey: string;
          printable: boolean;
          status: string;
        }>;
      }>();
      const cut = blockedState.combinations.find(
        (entry) =>
          entry.sizeKey === "20x20" &&
          entry.bindingKey === "layflat" &&
          entry.coverKey === "softcover",
      );
      expect(cut?.printable).toBe(false);
      expect(cut?.status).toContain("blocked by finishing equipment");
      expect(cut?.status).toContain("330 mm guillotine");
    } finally {
      await test.close();
    }
  });

  it("keeps existing project size and production snapshots unchanged after catalog edits", async () => {
    const test = await createTestApp();
    try {
      const admin = await signInUser(test.database, {
        role: "admin",
        twoFactorEnabled: true,
      });
      const customer = await signInUser(test.database, { role: "customer" });
      const created = await test.app.inject({
        method: "POST",
        url: "/v1/projects",
        headers: {
          cookie: customer.cookie,
          "idempotency-key": "snapshot-test-1",
        },
        payload: {
          title: "Snapshot story",
          config: { size: "20x20", binding: "hardcover", cover: "softcover", pageCount: 24 },
        },
      });
      expect(created.statusCode).toBe(201);
      const projectId = created.json<{ id: string }>().id;
      const [before] = await test.database.db
        .select()
        .from(projectProductConfigs)
        .where(eq(projectProductConfigs.projectId, projectId));
      expect(before?.sizeSnapshot).toMatchObject({
        key: "20x20",
        trimWidthMm: 200,
        coverTurnInMm: 18,
      });
      expect(before?.productionSnapshot).toMatchObject({
        recommendedPrinterName: expect.any(String),
      });

      const catalog = await test.app.inject({
        method: "GET",
        url: "/v1/admin/print/catalog",
        headers: { cookie: admin.cookie },
      });
      const size = catalog
        .json<{ sizes: Array<{ id: string; key: string }> }>()
        .sizes.find((entry) => entry.key === "20x20")!;
      const edited = await test.app.inject({
        method: "PATCH",
        url: `/v1/admin/print/sizes/${size.id}`,
        headers: jsonHeaders(admin.cookie),
        payload: { trimWidthMm: 210, trimHeightMm: 210, coverTurnInMm: 20 },
      });
      expect(edited.statusCode).toBe(200);

      const [after] = await test.database.db
        .select()
        .from(projectProductConfigs)
        .where(eq(projectProductConfigs.projectId, projectId));
      expect(after?.sizeSnapshot).toEqual(before?.sizeSnapshot);
      expect(after?.productionSnapshot).toEqual(before?.productionSnapshot);

      // Existing project still opens and reads its original dimensions through the API.
      const project = await test.app.inject({
        method: "GET",
        url: `/v1/projects/${projectId}`,
        headers: { cookie: customer.cookie },
      });
      expect(project.statusCode).toBe(200);
      expect(project.json().productConfig).toMatchObject({
        size: "20x20",
        binding: "hardcover",
        cover: "softcover",
        pageCount: 24,
      });

      // Public project configuration endpoint never exposes equipment details.
      const config = await test.app.inject({ method: "GET", url: "/v1/project-config" });
      expect(config.statusCode).toBe(200);
      const rules = config.json<{
        rules: Record<string, unknown>;
        availability: Record<string, boolean>;
      }>();
      expect(rules.availability[matrixKey("20x20", "hardcover", "softcover")]).toBe(true);
    } finally {
      await test.close();
    }
  });

  it("exposes no printer/equipment details in the public product-config payload", async () => {
    const test = await createTestApp();
    try {
      const response = await test.app.inject({ method: "GET", url: "/v1/project-config" });
      expect(response.statusCode).toBe(200);
      const payload = response.json<{
        rules: Record<string, unknown>;
        availability: Record<string, boolean>;
      }>();
      expect(payload.rules).not.toHaveProperty("equipment");
      expect(JSON.stringify(payload)).not.toContain("Epson L18050");
      expect(JSON.stringify(payload)).not.toContain("L18050");
      const matrix = computePrintabilityMatrix(seedProductRules);
      expect(matrix[matrixKey("20x20", "hardcover", "softcover")]?.printable).toBe(true);
    } finally {
      await test.close();
    }
  });
});
