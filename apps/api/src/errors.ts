import type { FastifyError, FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { ZodError } from "zod";

import { HttpError } from "./lib/http";
import { captureException } from "./observability";

export interface ProblemDetails {
  type: string;
  title: string;
  status: number;
  detail: string;
  instance: string;
  requestId: string;
  errors?: Array<{ path: string; message: string }>;
}

const STATUS_TITLES: Record<number, string> = {
  400: "Bad Request",
  401: "Unauthorized",
  403: "Forbidden",
  404: "Not Found",
  409: "Conflict",
  413: "Payload Too Large",
  415: "Unsupported Media Type",
  422: "Unprocessable Content",
  429: "Too Many Requests",
  500: "Internal Server Error",
  503: "Service Unavailable",
};

function titleFor(status: number): string {
  return STATUS_TITLES[status] ?? "Internal Server Error";
}

function sendProblem(
  reply: FastifyReply,
  request: FastifyRequest,
  problem: Omit<ProblemDetails, "instance" | "requestId"> & Record<string, unknown>,
): void {
  const body: ProblemDetails = {
    ...problem,
    instance: request.url,
    requestId: request.id,
  };

  void reply
    .status(problem.status)
    .header("content-type", "application/problem+json; charset=utf-8")
    .send(body);
}

export function registerErrorHandler(app: FastifyInstance): void {
  app.setNotFoundHandler((request, reply) => {
    sendProblem(reply, request, {
      type: "about:blank",
      title: "Not Found",
      status: 404,
      detail: "The requested resource does not exist.",
    });
  });

  app.setErrorHandler((error: FastifyError, request, reply) => {
    if (error instanceof ZodError) {
      sendProblem(reply, request, {
        type: "about:blank",
        title: "Bad Request",
        status: 400,
        detail: "Request validation failed.",
        errors: error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      });
      return;
    }

    if (error.validation) {
      sendProblem(reply, request, {
        type: "about:blank",
        title: "Bad Request",
        status: 400,
        detail: "Request validation failed.",
        errors: error.validation.map((issue) => ({
          path: issue.instancePath,
          message: issue.message ?? "Invalid value",
        })),
      });
      return;
    }

    const status = error.statusCode && error.statusCode >= 400 ? error.statusCode : 500;

    if (status >= 500) {
      request.log.error({ err: error, requestId: request.id }, "unhandled request error");
      captureException(error);
    } else {
      request.log.warn({ err: error, requestId: request.id }, "request rejected");
    }

    sendProblem(reply, request, {
      type: "about:blank",
      title: titleFor(status),
      status,
      detail:
        status >= 500
          ? "An unexpected error occurred. The request id can be used to trace it."
          : error.message,
      ...(error instanceof HttpError && error.details ? error.details : {}),
    });
  });
}
