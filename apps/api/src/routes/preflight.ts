import { resolveApiSession } from "@photobook/auth";
import { documents } from "@photobook/db/schema";
import {
  documentRules,
  migrateDocument,
  orderGate,
  preflight,
  summarisePreflight,
} from "@photobook/document";
import { eq } from "drizzle-orm";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";

import { validateIncomingDocument } from "../lib/document-validation";
import { HttpError, requireDatabase } from "../lib/http";
import { syncPrintSettings } from "../lib/print-settings";
import { loadProject, requireProjectAccess } from "../lib/project-service";
import {
  preflightBodySchema,
  preflightResponseSchema,
  problemResponses,
  projectParamsSchema,
} from "../schemas";

export const preflightRoutes: FastifyPluginAsyncZod = async (app) => {
  app.post(
    "/projects/:id/preflight",
    {
      schema: {
        tags: ["documents"],
        summary: "Run the shared print pre-flight checks",
        description:
          "Runs the same pure pre-flight engine as the editor. Pass an unsaved document for live checks, or omit it to check the saved document.",
        params: projectParamsSchema,
        body: preflightBodySchema,
        response: { 200: preflightResponseSchema, ...problemResponses },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      await syncPrintSettings(db);
      const session = await resolveApiSession(db, request.headers.cookie);
      const project = await loadProject(db, request.params.id);
      requireProjectAccess(project, session);

      let document;
      if (request.body.document !== undefined) {
        document = validateIncomingDocument(request.body.document, request.params.id);
      } else {
        const [row] = await db
          .select({ document: documents.document })
          .from(documents)
          .where(eq(documents.projectId, request.params.id))
          .limit(1);
        if (!row) throw new HttpError(404, "This project has no saved document to check.");
        try {
          document = migrateDocument(row.document);
        } catch {
          throw new HttpError(400, "The saved document could not be checked.");
        }
      }

      const issues = preflight(document, documentRules());
      const summary = summarisePreflight(issues);
      const gate = orderGate(issues);
      reply.header("cache-control", "no-store");
      return {
        issues,
        summary,
        gate: {
          allowed: gate.allowed,
          requiresConfirmation: gate.requiresConfirmation,
          blockers: gate.blockers.map((issue) => issue.id),
          warnings: gate.warnings.map((issue) => issue.id),
        },
      };
    },
  );
};
