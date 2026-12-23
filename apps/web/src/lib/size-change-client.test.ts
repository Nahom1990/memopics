// @vitest-environment jsdom
import {
  changeDocumentSize,
  createStarterDocument,
  type PhotoBookDocument,
} from "@photobook/document";
import type { ProductConfig } from "@photobook/projects";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  runSizeChangeOnClient,
  shouldUseSizeChangeWorker,
  SIZE_CHANGE_WORKER_MIN_ELEMENTS,
  SIZE_CHANGE_WORKER_MIN_SPREADS,
  SizeChangeClientError,
  type SizeChangeWorkerRequest,
  type SizeChangeWorkerResponse,
} from "./size-change-client";

const config: ProductConfig = {
  size: "20x20",
  binding: "hardcover",
  cover: "softcover",
  pageCount: 24,
};

const targetConfig: ProductConfig = { ...config, size: "a5" };

function documentFixture(): PhotoBookDocument {
  return createStarterDocument({
    projectId: "size-worker-test",
    title: "Worker test",
    config,
    photos: Array.from({ length: 6 }, (_, index) => ({
      id: `photo-${index}`,
      width: 2400,
      height: 1600,
      dpi: 300,
    })),
    now: "2026-12-15T00:00:00.000Z",
  });
}

function documentWithSpreadsFixture(spreadCount: number): PhotoBookDocument {
  const base = documentFixture();
  const template = base.spreads[0]!;
  return {
    ...base,
    spreads: Array.from({ length: spreadCount }, (_, index) => ({
      ...structuredClone(template),
      id: `spread-${index}`,
      pages: template.pages.map((page, pageIndex) => ({
        ...page,
        id: `spread-${index}-page-${pageIndex}`,
      })),
      elements: template.elements.map((element, elementIndex) => ({
        ...structuredClone(element),
        id: `spread-${index}-element-${elementIndex}`,
      })),
    })),
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("size change client threshold and worker transport", () => {
  it("uses content size thresholds and can be forced", () => {
    const small = documentWithSpreadsFixture(2);
    expect(small.spreads.length).toBeLessThan(SIZE_CHANGE_WORKER_MIN_SPREADS);
    expect(shouldUseSizeChangeWorker(small)).toBe(false);
    expect(shouldUseSizeChangeWorker(small, { force: true })).toBe(true);

    const manySpreads = documentWithSpreadsFixture(SIZE_CHANGE_WORKER_MIN_SPREADS);
    expect(shouldUseSizeChangeWorker(manySpreads)).toBe(true);

    const manyElements = documentWithSpreadsFixture(1);
    const repeatedElements = Array.from(
      { length: SIZE_CHANGE_WORKER_MIN_ELEMENTS },
      (_, index) => ({
        ...structuredClone(manyElements.spreads[0]!.elements[0]!),
        id: `element-${index}`,
      }),
    );
    manyElements.spreads[0] = { ...manyElements.spreads[0]!, elements: repeatedElements };
    expect(shouldUseSizeChangeWorker(manyElements)).toBe(true);
  });

  it("runs directly when no worker is available and reports direct progress", async () => {
    const document = documentFixture();
    const progress: string[] = [];
    const result = await runSizeChangeOnClient(
      { projectDocument: document, targetConfig },
      { onProgress: (update) => progress.push(update.phase) },
    );
    const expected = changeDocumentSize({ projectDocument: document, targetConfig });
    expect(result.mode).toBe(expected.mode);
    expect(result.document.product.size).toBe("a5");
    expect(progress).toEqual(["direct"]);
  });

  it("uses the module worker for large or forced work and resolves its result", async () => {
    const document = documentFixture();
    const progress: string[] = [];
    const receivedRequests: SizeChangeWorkerRequest[] = [];
    class FakeWorker {
      onmessage: ((event: MessageEvent<SizeChangeWorkerResponse>) => void) | null = null;
      onerror: ((event: ErrorEvent) => void) | null = null;
      terminated = false;
      constructor(_url: URL, _options?: WorkerOptions) {}
      postMessage(request: SizeChangeWorkerRequest) {
        receivedRequests.push(request);
        const result = changeDocumentSize({
          projectDocument: request.projectDocument,
          targetConfig: request.targetConfig,
          rules: request.rules,
          sourceVariantDocument: request.sourceVariantDocument ?? null,
          targetVariantDocument: request.targetVariantDocument ?? null,
          targetVariantFlaggedPageKeys: request.targetVariantFlaggedPageKeys ?? [],
        });
        queueMicrotask(() => {
          this.onmessage?.({
            data: { id: request.id, ok: true, result } as SizeChangeWorkerResponse,
          } as MessageEvent<SizeChangeWorkerResponse>);
        });
      }
      terminate() {
        this.terminated = true;
      }
    }
    vi.stubGlobal("Worker", FakeWorker);
    const result = await runSizeChangeOnClient(
      { projectDocument: document, targetConfig },
      { forceWorker: true, onProgress: (update) => progress.push(update.phase) },
    );
    expect(receivedRequests[0]?.targetConfig.size).toBe("a5");
    expect(result.document.product.size).toBe("a5");
    expect(progress).toEqual(["worker"]);
  });

  it("falls back synchronously when worker startup fails but preserves mapper errors", async () => {
    const document = documentFixture();
    let attempts = 0;
    class StartupFailWorker {
      onmessage: ((event: MessageEvent<SizeChangeWorkerResponse>) => void) | null = null;
      onerror: ((event: ErrorEvent) => void) | null = null;
      constructor(_url: URL, _options?: WorkerOptions) {
        attempts += 1;
      }
      postMessage() {
        queueMicrotask(() => this.onerror?.(new ErrorEvent("error", { message: "blocked" })));
      }
      terminate() {}
    }
    vi.stubGlobal("Worker", StartupFailWorker);
    const fallbackProgress: string[] = [];
    const fallback = await runSizeChangeOnClient(
      { projectDocument: document, targetConfig },
      { forceWorker: true, onProgress: (update) => fallbackProgress.push(update.phase) },
    );
    expect(attempts).toBe(1);
    expect(fallback.document.product.size).toBe("a5");
    expect(fallbackProgress).toEqual(["worker", "direct"]);

    class RejectingWorker {
      onmessage: ((event: MessageEvent<SizeChangeWorkerResponse>) => void) | null = null;
      onerror: ((event: ErrorEvent) => void) | null = null;
      constructor(_url: URL, _options?: WorkerOptions) {}
      postMessage(request: SizeChangeWorkerRequest) {
        queueMicrotask(() => {
          this.onmessage?.({
            data: {
              id: request.id,
              ok: false,
              error: "Invalid resize",
              code: "invalid-target",
            } as SizeChangeWorkerResponse,
          } as MessageEvent<SizeChangeWorkerResponse>);
        });
      }
      terminate() {}
    }
    vi.stubGlobal("Worker", RejectingWorker);
    await expect(
      runSizeChangeOnClient({ projectDocument: document, targetConfig }, { forceWorker: true }),
    ).rejects.toBeInstanceOf(SizeChangeClientError);
  });
});
