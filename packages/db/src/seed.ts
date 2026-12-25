import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  composeStarterTemplate,
  createTemplateDocument,
  createTemplateSizeVariant,
  defaultThemes,
  ensureTemplateOriginIds,
  markTemplateVariantReviewed,
  type TemplateSizeVariant,
} from "@photobook/document";
import { placeholderPriceList } from "@photobook/pricing";
import { configureProductRules, defaultProductConfig, getProductRules } from "@photobook/projects";
import { asc, eq } from "drizzle-orm";

import { loadProductRules, seedPrintCatalog } from "./print-catalog";
import { z } from "zod";

import type { Database } from "./client";
import {
  catalogGroups,
  featureFlags,
  priceListVersions,
  priceLists,
  pricingBankAccounts,
  series,
  siteSettings,
  templates,
  templateGroups,
  templateVersions,
  themes,
} from "./schema";

const groupSchema = z.object({
  key: z.string().min(1),
  slug: z.string().min(1),
  name: z.string().min(1),
  description: z.string().optional(),
  kind: z.enum(["group", "subgroup"]),
  parentKey: z.string().min(1).optional(),
  sortOrder: z.number().int(),
  metadata: z.record(z.string(), z.unknown()).optional(),
});

const seriesSchema = z.object({
  key: z.string().min(1),
  slug: z.string().min(1),
  name: z.string().min(1),
  description: z.string().optional(),
  sortOrder: z.number().int(),
  heroImageUrl: z.string().min(1).optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
});

const templateSchema = z.object({
  key: z.string().min(1),
  slug: z.string().min(1),
  seriesKey: z.string().min(1),
  name: z.string().min(1),
  description: z.string().optional(),
  coverImageUrl: z.string().min(1),
  priceFromMinor: z.number().int().nonnegative(),
  currency: z.string().length(3),
  status: z.enum(["draft", "published", "unpublished", "archived"]).default("published"),
  isCustom: z.boolean().default(false),
  groups: z.array(z.string().min(1)).default([]),
  metadata: z.record(z.string(), z.unknown()).optional(),
});

const catalogSchema = z.object({
  groups: z.array(groupSchema),
  series: z.array(seriesSchema),
  templates: z.array(templateSchema),
});

const siteContentSchema = z.object({
  settings: z.record(z.string(), z.unknown()),
  faq: z.array(
    z.object({
      question: z.string().min(1),
      answer: z.string().min(1),
    }),
  ),
  about: z.record(z.string(), z.unknown()),
});

export interface SeedResult {
  groups: number;
  series: number;
  templates: number;
  settings: number;
}

function templateConfigFromMetadata(metadata: Record<string, unknown> | undefined) {
  const strings = (value: unknown) =>
    Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];
  return defaultProductConfig(
    {
      sizes: strings(metadata?.sizes),
      bindings: strings(metadata?.bindings),
    },
    getProductRules(),
  );
}

function metadataStrings(metadata: Record<string, unknown> | undefined, key: string): string[] {
  const value = metadata?.[key];
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === "string")
    : [];
}

function metadataNumber(
  metadata: Record<string, unknown> | undefined,
  key: string,
  fallback: number,
): number {
  const value = metadata?.[key];
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

const contentDirectory = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "content");

async function readJson(path: string): Promise<unknown> {
  return JSON.parse(await readFile(path, "utf8")) as unknown;
}

export async function seedDatabase(
  db: Database,
  directory: string = contentDirectory,
): Promise<SeedResult> {
  const catalog = catalogSchema.parse(await readJson(join(directory, "catalog.json")));
  const siteContent = siteContentSchema.parse(await readJson(join(directory, "site-content.json")));
  await seedPrintCatalog(db);
  configureProductRules(await loadProductRules(db));

  await db.transaction(async (tx) => {
    const groupIds = new Map<string, string>();
    const orderedGroups = [...catalog.groups].sort((left, right) => {
      if (left.kind !== right.kind) {
        return left.kind === "group" ? -1 : 1;
      }
      return left.sortOrder - right.sortOrder;
    });

    for (const group of orderedGroups) {
      const parentId = group.parentKey ? groupIds.get(group.parentKey) : undefined;
      if (group.parentKey && !parentId) {
        throw new Error(`Seed group ${group.key} references missing parent ${group.parentKey}.`);
      }

      const [row] = await tx
        .insert(catalogGroups)
        .values({
          key: group.key,
          slug: group.slug,
          name: group.name,
          description: group.description,
          kind: group.kind,
          parentId: parentId ?? null,
          sortOrder: group.sortOrder,
          metadata: group.metadata ?? {},
        })
        .onConflictDoUpdate({
          target: catalogGroups.key,
          set: {
            slug: group.slug,
            name: group.name,
            description: group.description,
            kind: group.kind,
            parentId: parentId ?? null,
            sortOrder: group.sortOrder,
            isActive: true,
            metadata: group.metadata ?? {},
            updatedAt: new Date(),
          },
        })
        .returning({ id: catalogGroups.id });

      if (!row) {
        throw new Error(`Failed to seed catalog group ${group.key}.`);
      }
      groupIds.set(group.key, row.id);
    }

    const seriesIds = new Map<string, string>();
    for (const entry of catalog.series) {
      const [row] = await tx
        .insert(series)
        .values({
          key: entry.key,
          slug: entry.slug,
          name: entry.name,
          description: entry.description,
          sortOrder: entry.sortOrder,
          heroImageUrl: entry.heroImageUrl,
          metadata: entry.metadata ?? {},
        })
        .onConflictDoUpdate({
          target: series.key,
          set: {
            slug: entry.slug,
            name: entry.name,
            description: entry.description,
            sortOrder: entry.sortOrder,
            isActive: true,
            heroImageUrl: entry.heroImageUrl,
            metadata: entry.metadata ?? {},
            updatedAt: new Date(),
          },
        })
        .returning({ id: series.id });

      if (!row) {
        throw new Error(`Failed to seed series ${entry.key}.`);
      }
      seriesIds.set(entry.key, row.id);
    }

    const themeIds: string[] = [];
    for (const theme of defaultThemes) {
      const [row] = await tx
        .insert(themes)
        .values({
          key: theme.id,
          slug: theme.id,
          name: theme.id.charAt(0).toUpperCase() + theme.id.slice(1),
          description: `Editor theme ${theme.id}.`,
          palette: { accentColors: theme.accentColors },
          fontPairing: theme.fontPairing,
          backgroundSet: theme.background ? [theme.background] : [],
          stickerSet: theme.stickerIds ?? [],
          defaultLook: {},
        })
        .onConflictDoUpdate({
          target: themes.key,
          set: {
            name: theme.id.charAt(0).toUpperCase() + theme.id.slice(1),
            palette: { accentColors: theme.accentColors },
            fontPairing: theme.fontPairing,
            backgroundSet: theme.background ? [theme.background] : [],
            stickerSet: theme.stickerIds ?? [],
            defaultLook: {},
            isActive: true,
            updatedAt: new Date(),
          },
        })
        .returning({ id: themes.id });
      if (!row) throw new Error(`Failed to seed theme ${theme.id}.`);
      themeIds.push(row.id);
    }

    for (const [index, entry] of catalog.templates.entries()) {
      const seriesId = seriesIds.get(entry.seriesKey);
      if (!seriesId) {
        throw new Error(`Template ${entry.key} references missing series ${entry.seriesKey}.`);
      }
      const themeId = themeIds[index % Math.max(1, themeIds.length)] ?? null;

      const [row] = await tx
        .insert(templates)
        .values({
          key: entry.key,
          slug: entry.slug,
          seriesId,
          themeId,
          name: entry.name,
          description: entry.description,
          coverImageUrl: entry.coverImageUrl,
          priceFromMinor: entry.priceFromMinor,
          currency: entry.currency,
          status: entry.status,
          isCustom: entry.isCustom,
          sortOrder: index,
          tags: metadataStrings(entry.metadata, "tags"),
          gallery: metadataStrings(entry.metadata, "gallery"),
          availableSizes: metadataStrings(entry.metadata, "sizes"),
          availableBindings: metadataStrings(entry.metadata, "bindings"),
          minPages: metadataNumber(entry.metadata, "minPages", 24),
          maxPages: metadataNumber(entry.metadata, "maxPages", 200),
          featured: entry.metadata?.featured === true,
          translationKey: `template.${entry.slug}`,
          metadata: entry.metadata ?? {},
        })
        .onConflictDoUpdate({
          target: templates.key,
          set: {
            slug: entry.slug,
            seriesId,
            themeId,
            name: entry.name,
            description: entry.description,
            coverImageUrl: entry.coverImageUrl,
            priceFromMinor: entry.priceFromMinor,
            currency: entry.currency,
            status: entry.status,
            isCustom: entry.isCustom,
            sortOrder: index,
            tags: metadataStrings(entry.metadata, "tags"),
            gallery: metadataStrings(entry.metadata, "gallery"),
            availableSizes: metadataStrings(entry.metadata, "sizes"),
            availableBindings: metadataStrings(entry.metadata, "bindings"),
            minPages: metadataNumber(entry.metadata, "minPages", 24),
            maxPages: metadataNumber(entry.metadata, "maxPages", 200),
            featured: entry.metadata?.featured === true,
            translationKey: `template.${entry.slug}`,
            metadata: entry.metadata ?? {},
            updatedAt: new Date(),
          },
        })
        .returning({ id: templates.id });

      if (!row) {
        throw new Error(`Failed to seed template ${entry.key}.`);
      }

      const groupRows = entry.groups.map((groupKey, groupIndex) => {
        const groupId = groupIds.get(groupKey);
        if (!groupId) {
          throw new Error(`Template ${entry.key} references missing group ${groupKey}.`);
        }
        return { templateId: row.id, groupId, isPrimary: groupIndex === 0 };
      });

      await tx.delete(templateGroups).where(eq(templateGroups.templateId, row.id));
      if (groupRows.length > 0) {
        await tx.insert(templateGroups).values(groupRows);
      }

      const [existingVersion] = await tx
        .select({ id: templateVersions.id })
        .from(templateVersions)
        .where(eq(templateVersions.templateId, row.id))
        .limit(1);
      if (!existingVersion && !entry.isCustom) {
        const theme = defaultThemes[index % defaultThemes.length]!;
        const generated = createTemplateDocument({
          templateId: row.id,
          name: entry.name,
          config: templateConfigFromMetadata(entry.metadata),
          theme,
          now: "2026-12-11T00:00:00.000Z",
        });
        const starterKind = entry.metadata?.starterKind;
        const document =
          starterKind === "travel" || starterKind === "baby" || starterKind === "wedding"
            ? composeStarterTemplate(generated, starterKind)
            : generated;
        document.template = {
          id: row.id,
          name: entry.name,
          version: 1,
        };
        const stamped = ensureTemplateOriginIds(document);
        const variants: Record<string, TemplateSizeVariant> = {};
        if (
          entry.status === "published" &&
          (starterKind === "travel" || starterKind === "baby" || starterKind === "wedding")
        ) {
          const rules = getProductRules();
          const reviewedSizes = new Set([
            stamped.product.size,
            "a4",
            "27x27",
            "a5-landscape",
            "8x10",
          ]);
          const generatedAt = "2026-12-11T00:00:00.000Z";
          for (const size of [...rules.sizes].sort(
            (left, right) => left.sortOrder - right.sortOrder,
          )) {
            if (!size.enabled || size.key === stamped.product.size) continue;
            if (!size.allowedBindings.includes(stamped.product.binding)) continue;
            let variant = createTemplateSizeVariant(stamped, size.key, { rules, now: generatedAt });
            if (variant.status === "auto" && reviewedSizes.has(size.key)) {
              variant = markTemplateVariantReviewed(variant, stamped, { rules, now: generatedAt });
            }
            variants[size.key] = variant;
          }
        }
        await tx.insert(templateVersions).values({
          templateId: row.id,
          version: 1,
          status: entry.status === "published" ? "published" : "draft",
          document: stamped as unknown as Record<string, unknown>,
          baseSizeId: stamped.product.size,
          variants: variants as unknown as Record<string, unknown>,
          changeSummary: "Seeded starter template",
          publishedAt: entry.status === "published" ? new Date("2026-12-11T00:00:00.000Z") : null,
        });
      }
    }

    const settings: Array<[string, unknown, string]> = [
      ["brand", siteContent.settings.brand, "Brand name and configurable slogans."],
      ["currency", siteContent.settings.currency, "Currency and locale for Intl formatting."],
      [
        "orders",
        {
          prefix: "LUMA",
          defaultPhoneCountry: "ET",
          maxCopies: 5,
          statusEmailsEnabled: true,
          productionRequiresFullPayment: false,
          orderRetentionDays: 30,
        },
        "Order code prefix, phone default country, copy limit, notification and retention settings.",
      ],
      [
        "orderAlerts",
        {
          unpaidAttentionDays: 3,
          readyNotCollectedDays: 7,
          notifyOwnerOnNewOrder: false,
          notifyOwnerOnCustomerReport: false,
          ownerEmail: "",
        },
        "Admin dashboard attention thresholds and optional owner notification emails.",
      ],
      [
        "orderRetentionPolicy",
        {
          orderRecordYears: 7,
          photoRetentionDays: 30,
          legalReviewRequired: true,
          legalReviewOwner: "studio owner",
        },
        "Configurable order/contact record retention (default 7 years) pending owner legal review.",
      ],
      [
        "orderConsent",
        {
          textVersion: "order-consent-v1",
          privacyPageVersion: "privacy-2026-11-30",
          consentText:
            "I agree to the privacy policy and to Luma using these details to fulfil this order.",
        },
        "Versioned checkout privacy consent wording recorded immutably with each order.",
      ],
      ["contact", siteContent.settings.contact, "Owner-supplied contact details; may be empty."],
      [
        "socials",
        siteContent.settings.socials,
        "Owner-supplied social links; empty values hidden.",
      ],
      ["legal", siteContent.settings.legal, "Legal review status and page list."],
      ["faq", siteContent.faq, "Frequently asked questions."],
      ["about", siteContent.about, "About page content."],
    ];

    for (const [key, value, description] of settings) {
      await tx
        .insert(siteSettings)
        .values({ key, value, description })
        .onConflictDoUpdate({
          target: siteSettings.key,
          set: { value, description, updatedAt: new Date() },
        });
    }

    const flags: Array<[string, boolean, string]> = [
      ["smart_creation", false, "Smart creation UI and AI pipeline (Phase 6)."],
      ["clamav_scan", false, "Optional antivirus scan; disabled until ClamAV is deployed."],
      ["llm_suggestions", false, "Optional vision-model title suggestions (opt-in)."],
    ];
    for (const [key, enabled, description] of flags) {
      await tx
        .insert(featureFlags)
        .values({ key, enabled, description })
        .onConflictDoUpdate({
          target: featureFlags.key,
          set: { enabled, description, updatedAt: new Date() },
        });
    }

    const [existingList] = await tx
      .select({ id: priceLists.id, activeVersionId: priceLists.activeVersionId })
      .from(priceLists)
      .where(eq(priceLists.key, "default"))
      .limit(1);
    let priceListId = existingList?.id;
    if (!priceListId) {
      const [createdList] = await tx
        .insert(priceLists)
        .values({ key: "default", name: "Default price list" })
        .returning({ id: priceLists.id });
      if (!createdList) throw new Error("Failed to seed the default price list.");
      priceListId = createdList.id;
    }
    const versionRows = await tx
      .select({ id: priceListVersions.id, status: priceListVersions.status })
      .from(priceListVersions)
      .where(eq(priceListVersions.priceListId, priceListId))
      .orderBy(asc(priceListVersions.version));
    if (versionRows.length === 0) {
      const [createdVersion] = await tx
        .insert(priceListVersions)
        .values({
          priceListId,
          version: 1,
          status: "published",
          document: placeholderPriceList(),
          changeSummary: "Seeded placeholder price list (prices not yet reviewed).",
          publishedAt: new Date(),
        })
        .returning({ id: priceListVersions.id });
      if (!createdVersion) throw new Error("Failed to seed the default price list version.");
      await tx
        .update(priceLists)
        .set({ activeVersionId: createdVersion.id, updatedAt: new Date() })
        .where(eq(priceLists.id, priceListId));
    } else if (!existingList?.activeVersionId) {
      const published = versionRows.find((entry) => entry.status === "published");
      if (published) {
        await tx
          .update(priceLists)
          .set({ activeVersionId: published.id, updatedAt: new Date() })
          .where(eq(priceLists.id, priceListId));
      }
    }

    const existingBankAccounts = await tx
      .select({ id: pricingBankAccounts.id })
      .from(pricingBankAccounts)
      .limit(1);
    if (existingBankAccounts.length === 0) {
      await tx.insert(pricingBankAccounts).values([
        {
          bankName: "Commercial Bank of Ethiopia (EXAMPLE, replace)",
          accountName: "Luma Photo Books (EXAMPLE, replace)",
          accountNumber: "0000000000000 (EXAMPLE, replace)",
          branch: "Bole, Addis Ababa (EXAMPLE, replace)",
          instructions:
            "EXAMPLE, replace: add the owner's verified bank details before collecting payments.",
          active: true,
          sortOrder: 10,
        },
        {
          bankName: "Telebirr (EXAMPLE, replace)",
          accountName: "Luma Photo Books (EXAMPLE, replace)",
          accountNumber: "0900000000 (EXAMPLE, replace)",
          branch: "Addis Ababa (EXAMPLE, replace)",
          instructions:
            "EXAMPLE, replace: add the owner's verified mobile-money details before collecting payments.",
          active: true,
          sortOrder: 20,
        },
      ]);
    }
  });

  return {
    groups: catalog.groups.length,
    series: catalog.series.length,
    templates: catalog.templates.length,
    settings: Object.keys(siteContent.settings).length + 5,
  };
}
