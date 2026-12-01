import { siteSettings } from "@photobook/db/schema";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";

import { requireDatabase } from "../lib/http";
import {
  aboutResponseSchema,
  contentResponseSchema,
  faqItemSchema,
  faqResponseSchema,
  problemResponses,
  settingsResponseSchema,
} from "../schemas";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function removeEmptyStrings(value: unknown): unknown {
  if (!isRecord(value)) {
    return value;
  }

  return Object.fromEntries(
    Object.entries(value).filter(
      ([, entry]) => entry !== "" && entry !== null && entry !== undefined,
    ),
  );
}

function sanitizeSettings(settings: Record<string, unknown>): Record<string, unknown> {
  const sanitized = { ...settings };
  if (isRecord(sanitized.contact)) {
    const contact = removeEmptyStrings(sanitized.contact);
    sanitized.contact = contact;
  }
  if (isRecord(sanitized.socials)) {
    const socials = removeEmptyStrings(sanitized.socials);
    sanitized.socials = socials;
  }

  for (const key of ["contact", "socials"]) {
    const value = sanitized[key];
    if (isRecord(value)) {
      const meaningful = Object.keys(value).filter((entry) => entry !== "translationKey");
      if (meaningful.length === 0) {
        delete sanitized[key];
      }
    }
  }

  return sanitized;
}

async function readContent(app: Parameters<FastifyPluginAsyncZod>[0]) {
  const db = requireDatabase(app);
  const rows = await db.select().from(siteSettings);
  const settings = Object.fromEntries(rows.map((row) => [row.key, row.value]));
  const faq = Array.isArray(settings.faq)
    ? settings.faq
        .map((entry) => faqItemSchema.safeParse(entry))
        .filter((entry) => entry.success)
        .map((entry) => entry.data)
    : [];
  const about = isRecord(settings.about) ? settings.about : {};

  return {
    settings: sanitizeSettings(settings),
    faq,
    about,
  };
}

export const contentRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    "/content",
    {
      schema: {
        tags: ["content"],
        summary: "Public site content",
        description:
          "Brand, currency, contact, socials, legal status, FAQ and about content. Empty contact and social fields are omitted.",
        response: { 200: contentResponseSchema, ...problemResponses },
      },
    },
    async (_request, reply) => {
      reply.header("cache-control", "public, max-age=60, stale-while-revalidate=300");
      return readContent(app);
    },
  );

  app.get(
    "/content/faq",
    {
      schema: {
        tags: ["content"],
        summary: "FAQ entries",
        response: { 200: faqResponseSchema, ...problemResponses },
      },
    },
    async (_request, reply) => {
      const content = await readContent(app);
      reply.header("cache-control", "public, max-age=60");
      return { faq: content.faq };
    },
  );

  app.get(
    "/content/about",
    {
      schema: {
        tags: ["content"],
        summary: "About page content",
        response: { 200: aboutResponseSchema, ...problemResponses },
      },
    },
    async (_request, reply) => {
      const content = await readContent(app);
      reply.header("cache-control", "public, max-age=60");
      return { about: content.about };
    },
  );

  app.get(
    "/content/settings",
    {
      schema: {
        tags: ["content"],
        summary: "Public site settings",
        response: { 200: settingsResponseSchema, ...problemResponses },
      },
    },
    async (_request, reply) => {
      const content = await readContent(app);
      reply.header("cache-control", "public, max-age=60");
      return { settings: content.settings };
    },
  );
};
