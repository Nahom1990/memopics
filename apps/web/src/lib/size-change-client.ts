import {
  changeDocumentSize,
  type ChangeDocumentSizeResult,
  type PhotoBookDocument,
} from "@photobook/document";
import {
  configureProductRules,
  getProductRules,
  type ProductConfig,
  type ProductRules,
} from "@photobook/projects";

export const SIZE_CHANGE_WORKER_MIN_SPREADS = 20;
export const SIZE_CHANGE_WORKER_MIN_ELEMENTS = 100;

export interface SizeChangeClientInput {
  projectDocument: PhotoBookDocument;
  targetConfig: ProductConfig;
  sourceVariantDocument?: PhotoBookDocument | null;
  targetVariantDocument?: PhotoBookDocument | null;
  targetVariantFlaggedPageKeys?: string[];
  rules?: ProductRules;
}

export interface SizeChangeWorkerRequest {
  id: number;
  projectDocument: PhotoBookDocument;
  targetConfig: ProductConfig;
  rules: ProductRules;
  sourceVariantDocument?: PhotoBookDocument | null;
  targetVariantDocument?: PhotoBookDocument | null;
  targetVariantFlaggedPageKeys?: string[];
}

export type SizeChangeWorkerResponse =
  | { id: number; ok: true; result: ChangeDocumentSizeResult }
  | { id: number; ok: false; error: string; code?: string };

export interface SizeChangeProgress {
  phase: "worker" | "direct";
  pageCount: number;
  elementCount: number;
}

function elementCount(document: PhotoBookDocument): number {
  return [document.cover, ...document.spreads].reduce(
    (sum, spread) => sum + spread.elements.length,
    0,
  );
}

export function shouldUseSizeChangeWorker(
  document: PhotoBookDocument,
  options: { force?: boolean } = {},
): boolean {
  if (options.force) return true;
  return (
    document.spreads.length >= SIZE_CHANGE_WORKER_MIN_SPREADS ||
    elementCount(document) >= SIZE_CHANGE_WORKER_MIN_ELEMENTS
  );
}

function runDirect(input: SizeChangeClientInput): ChangeDocumentSizeResult {
  return changeDocumentSize({
    projectDocument: input.projectDocument,
    targetConfig: input.targetConfig,
    rules: input.rules ?? getProductRules(),
    sourceVariantDocument: input.sourceVariantDocument ?? null,
    targetVariantDocument: input.targetVariantDocument ?? null,
    targetVariantFlaggedPageKeys: input.targetVariantFlaggedPageKeys ?? [],
  });
}

function runInWorker(
  input: SizeChangeClientInput,
  rules: ProductRules,
  options: { onProgress?: (progress: SizeChangeProgress) => void; signal?: AbortSignal },
): Promise<ChangeDocumentSizeResult> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./size-change.worker.ts", import.meta.url), {
      type: "module",
    });
    const id = Date.now() + Math.floor(Math.random() * 100_000);
    let settled = false;
    const cleanup = () => {
      worker.onmessage = null;
      worker.onerror = null;
      worker.terminate();
      options.signal?.removeEventListener("abort", onAbort);
    };
    const onAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new DOMException("The size change was cancelled.", "AbortError"));
    };
    if (options.signal?.aborted) {
      onAbort();
      return;
    }
    options.signal?.addEventListener("abort", onAbort, { once: true });
    worker.onmessage = (event: MessageEvent<SizeChangeWorkerResponse>) => {
      const data = event.data;
      if (!data || data.id !== id || settled) return;
      settled = true;
      cleanup();
      if (data.ok) resolve(data.result);
      else reject(new SizeChangeClientError(data.error, data.code));
    };
    worker.onerror = () => {
      if (settled) return;
      // Worker startup can fail in constrained browsers. Reject a transport
      // error so the caller falls back to the same pure engine.
      settled = true;
      cleanup();
      reject(new Error("The background size adaptation worker could not start."));
    };
    options.onProgress?.({
      phase: "worker",
      pageCount: input.projectDocument.product.pageCount,
      elementCount: elementCount(input.projectDocument),
    });
    const request: SizeChangeWorkerRequest = {
      id,
      projectDocument: input.projectDocument,
      targetConfig: input.targetConfig,
      rules,
      sourceVariantDocument: input.sourceVariantDocument ?? null,
      targetVariantDocument: input.targetVariantDocument ?? null,
      targetVariantFlaggedPageKeys: input.targetVariantFlaggedPageKeys ?? [],
    };
    worker.postMessage(request);
  });
}

export class SizeChangeClientError extends Error {
  readonly code: string | undefined;

  constructor(message: string, code?: string) {
    super(message);
    this.name = "SizeChangeClientError";
    this.code = code;
  }
}

/**
 * Runs the validated document mapping either in a module worker (large books)
 * or synchronously in a microtask (small books / SSR tests).
 */
export async function runSizeChangeOnClient(
  input: SizeChangeClientInput,
  options: {
    onProgress?: (progress: SizeChangeProgress) => void;
    signal?: AbortSignal;
    forceWorker?: boolean;
  } = {},
): Promise<ChangeDocumentSizeResult> {
  const rules = input.rules ?? getProductRules();
  // The context payload comes from the server, but normalise defaults once in
  // the active realm so mapping uses the same rules as the UI preview.
  if (typeof window !== "undefined") configureProductRules(rules);
  const useWorker =
    typeof window !== "undefined" &&
    typeof Worker !== "undefined" &&
    shouldUseSizeChangeWorker(input.projectDocument, {
      ...(options.forceWorker !== undefined ? { force: options.forceWorker } : {}),
    });
  if (useWorker) {
    try {
      return await runInWorker(input, rules, options);
    } catch (cause) {
      if (cause instanceof DOMException && cause.name === "AbortError") throw cause;
      // Preserve a mapping rejection; only worker transport failures fall back.
      if (cause instanceof SizeChangeClientError) {
        throw new SizeChangeClientError(cause.message, cause.code);
      }
    }
  }
  options.onProgress?.({
    phase: "direct",
    pageCount: input.projectDocument.product.pageCount,
    elementCount: elementCount(input.projectDocument),
  });
  await Promise.resolve();
  return runDirect(input);
}
