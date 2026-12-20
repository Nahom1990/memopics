/// <reference lib="webworker" />

import { changeDocumentSize } from "@photobook/document";
import { configureProductRules } from "@photobook/projects";

import type { SizeChangeWorkerRequest, SizeChangeWorkerResponse } from "./size-change-client";

self.onmessage = (event: MessageEvent<SizeChangeWorkerRequest>) => {
  const request = event.data;
  try {
    configureProductRules(request.rules);
    const result = changeDocumentSize({
      projectDocument: request.projectDocument,
      targetConfig: request.targetConfig,
      rules: request.rules,
      sourceVariantDocument: request.sourceVariantDocument ?? null,
      targetVariantDocument: request.targetVariantDocument ?? null,
      targetVariantFlaggedPageKeys: request.targetVariantFlaggedPageKeys ?? [],
    });
    const response: SizeChangeWorkerResponse = {
      id: request.id,
      ok: true,
      result,
    };
    self.postMessage(response);
  } catch (cause) {
    const code =
      cause && typeof cause === "object" && "code" in cause && typeof cause.code === "string"
        ? cause.code
        : undefined;
    const response: SizeChangeWorkerResponse = {
      id: request.id,
      ok: false,
      error: cause instanceof Error ? cause.message : "Size adaptation failed.",
      ...(code ? { code } : {}),
    };
    self.postMessage(response);
  }
};
