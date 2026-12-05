import {
  assertDocumentSize,
  documentSchema,
  normaliseDocument,
  validateDocument,
  type PhotoBookDocument,
} from "@photobook/document";

import { HttpError } from "./http";

/** Normalise, schema-validate, invariant-check and size-check a document. */
export function validateIncomingDocument(input: unknown, projectId: string): PhotoBookDocument {
  let normalised: Record<string, unknown>;
  try {
    normalised = normaliseDocument(input);
  } catch {
    throw new HttpError(400, "The document must be an object.");
  }
  const parsed = documentSchema.safeParse(normalised);
  if (!parsed.success) {
    throw new HttpError(
      400,
      `The document is invalid: ${parsed.error.issues
        .slice(0, 4)
        .map((issue) => `${issue.path.join(".") || "document"}: ${issue.message}`)
        .join("; ")}`,
    );
  }
  if (parsed.data.projectId !== projectId) {
    throw new HttpError(400, "The document belongs to a different project.");
  }
  const issues = validateDocument(parsed.data);
  if (issues.length > 0) {
    throw new HttpError(400, issues.map((issue) => issue.message).join(" "));
  }
  try {
    assertDocumentSize(parsed.data);
  } catch (cause) {
    throw new HttpError(400, cause instanceof Error ? cause.message : "The document is too large.");
  }
  return parsed.data;
}
