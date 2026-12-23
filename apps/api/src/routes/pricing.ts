import {
  PricingError,
  quote,
  quoteInputSchema,
  type QuoteInput,
  type QuoteResult,
} from "@photobook/pricing";
import { validateProductConfig } from "@photobook/projects";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";

import { HttpError, requireDatabase } from "../lib/http";
import { combinationIsOfferable, loadPrintOfferState } from "../lib/print-offers";
import {
  bankAccountDto,
  loadActivePricing,
  listActiveBankAccounts,
  versionMeta,
  UNREVIEWED_PRICE_WARNING,
} from "../lib/pricing";
import {
  pricingProblemSchema,
  publicActivePricingSchema,
  quoteResultSchema,
} from "../lib/pricing-schemas";
import { problemResponses } from "../schemas";

function pricingHttpError(error: unknown): never {
  if (error instanceof PricingError) {
    throw new HttpError(422, error.message, { code: error.code, issues: error.issues });
  }
  throw error;
}

const pricingResponses = { ...problemResponses, 422: pricingProblemSchema };

export const pricingRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    "/pricing/active",
    {
      schema: {
        tags: ["pricing"],
        summary: "Read the active price list and active manual payment bank accounts",
        response: { 200: publicActivePricingSchema, ...problemResponses },
      },
    },
    async (_request, reply) => {
      const db = requireDatabase(app);
      const { list, version } = await loadActivePricing(db);
      const bankAccounts = await listActiveBankAccounts(db);
      const document = version.document;
      reply.header("cache-control", "no-store");
      return {
        list: { key: list.key, name: list.name },
        version: versionMeta(version, version.id),
        document,
        bankAccounts: bankAccounts.map((row) => bankAccountDto(row, false)),
        warnings: document.settings.pricesReviewed ? [] : [UNREVIEWED_PRICE_WARNING],
      };
    },
  );

  app.post(
    "/quotes",
    {
      schema: {
        tags: ["pricing"],
        summary: "Quote a photo book configuration against the active price list",
        description:
          "Returns an integer-santim itemised quote. The combination must be offerable in the print catalog and every paper, binding, cover and extra must be active.",
        body: quoteInputSchema,
        response: { 200: quoteResultSchema, ...pricingResponses },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      const { version } = await loadActivePricing(db);
      const input = request.body;
      const offerState = await loadPrintOfferState(db);

      const configIssues = validateProductConfig(
        {
          size: input.size,
          binding: input.binding,
          cover: input.cover,
          pageCount: input.pageCount,
        },
        offerState.rules,
      );
      if (configIssues.length > 0) {
        throw new HttpError(422, configIssues.map((issue) => issue.message).join(" "), {
          code: configIssues[0]!.code,
          issues: configIssues.map((issue) => ({
            code: issue.code,
            severity: "error",
            path: issue.field,
            message: issue.message,
          })),
        });
      }

      const offer = combinationIsOfferable(input, offerState.rules, offerState.combinations);
      if (!offer.ok) {
        throw new HttpError(422, offer.reason, {
          code: "combination_not_offerable",
          issues: [
            {
              code: "combination_not_offerable",
              severity: "error",
              path: "combination",
              message: offer.reason,
            },
          ],
        });
      }

      const quoteInput: QuoteInput = {
        pageCount: input.pageCount,
        size: input.size,
        binding: input.binding,
        cover: input.cover,
        premiumBoard: input.premiumBoard,
        extras: input.extras,
        ...(input.paperKey === undefined ? {} : { paperKey: input.paperKey }),
        ...(input.bindingVariantKey === undefined
          ? {}
          : { bindingVariantKey: input.bindingVariantKey }),
        ...(input.coverVariantKey === undefined ? {} : { coverVariantKey: input.coverVariantKey }),
      };
      let result: QuoteResult;
      try {
        result = quote(quoteInput, version.document);
      } catch (error) {
        return pricingHttpError(error);
      }
      reply.header("cache-control", "no-store");
      return result;
    },
  );
};
