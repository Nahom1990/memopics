import { resolveApiSession } from "@photobook/auth";
import { productEvents } from "@photobook/db/schema";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";

import { deleteProjectEvents } from "../lib/events";
import { requireDatabase } from "../lib/http";
import {
  assertLoadedProjectEditable,
  loadProject,
  requireProjectAccess,
} from "../lib/project-service";
import {
  deleteEventsResponseSchema,
  problemResponses,
  productEventBodySchema,
  productEventResponseSchema,
  projectParamsSchema,
} from "../schemas";

/**
 * First-party product events. There is deliberately no third-party forwarding,
 * no cookie value, no free-form metadata and no photo content in this route.
 */
export const eventRoutes: FastifyPluginAsyncZod = async (app) => {
  app.post(
    "/projects/:id/events",
    {
      schema: {
        tags: ["events"],
        summary: "Record a first-party product event",
        params: projectParamsSchema,
        body: productEventBodySchema,
        response: { 202: productEventResponseSchema, ...problemResponses },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      const session = await resolveApiSession(db, request.headers.cookie);
      const project = await loadProject(db, request.params.id);
      requireProjectAccess(project, session);
      await db.insert(productEvents).values({
        projectId: request.params.id,
        name: request.body.name,
        properties: request.body.properties,
      });
      reply.status(202).header("cache-control", "no-store");
      return { accepted: true as const };
    },
  );

  app.delete(
    "/projects/:id/events",
    {
      schema: {
        tags: ["events"],
        summary: "Delete all product events for a project",
        description: "User-facing deletion path for the first-party event log.",
        params: projectParamsSchema,
        response: { 200: deleteEventsResponseSchema, ...problemResponses },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      const session = await resolveApiSession(db, request.headers.cookie);
      const project = await loadProject(db, request.params.id);
      requireProjectAccess(project, session);
      assertLoadedProjectEditable(project);
      const deleted = await deleteProjectEvents(db, request.params.id);
      reply.header("cache-control", "no-store");
      return { deleted };
    },
  );
};
