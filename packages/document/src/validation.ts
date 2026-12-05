import {
  coverWrapMm,
  getBinding,
  getSize,
  validateProductConfig,
  type ProductRules,
  defaultProductRules,
} from "@photobook/projects";

import type { PhotoBookDocument } from "./types";
import { documentSchema } from "./types";
import { pagesPerSpread } from "./units";

export const DOCUMENT_MAX_BYTES = 5_000_000;

export interface DocumentIssue {
  path: string;
  code: string;
  message: string;
}

export class DocumentValidationError extends Error {
  readonly issues: DocumentIssue[];

  constructor(issues: DocumentIssue[]) {
    super(issues.map((issue) => `${issue.path}: ${issue.message}`).join("; "));
    this.name = "DocumentValidationError";
    this.issues = issues;
  }
}

function duplicateIds<T extends { id: string }>(items: T[], path: string): DocumentIssue[] {
  const seen = new Set<string>();
  const issues: DocumentIssue[] = [];
  items.forEach((item, index) => {
    if (seen.has(item.id)) {
      issues.push({
        path: `${path}.${index}.id`,
        code: "duplicate-id",
        message: `Duplicate id ${item.id}.`,
      });
    }
    seen.add(item.id);
  });
  return issues;
}

export function validateDocument(
  input: unknown,
  rules: ProductRules = defaultProductRules,
): DocumentIssue[] {
  const parsed = documentSchema.safeParse(input);
  if (!parsed.success) {
    return parsed.error.issues.map((issue) => ({
      path: issue.path.join(".") || "document",
      code: issue.code,
      message: issue.message,
    }));
  }

  const document = parsed.data;
  const issues: DocumentIssue[] = [];
  const size = getSize(document.product.size, rules);
  const binding = getBinding(document.product.binding, rules);
  const expectedPages = pagesPerSpread(document);
  const pageCount = document.spreads.reduce((sum, spread) => sum + spread.pages.length, 0);

  for (const issue of validateProductConfig(
    {
      size: document.product.size,
      binding: document.product.binding,
      cover: document.product.coverType,
      pageCount,
    },
    rules,
  )) {
    issues.push({ path: "product", code: issue.code, message: issue.message });
  }

  if (document.product.pageCount !== pageCount) {
    issues.push({
      path: "product.pageCount",
      code: "page-count-mismatch",
      message: `Product says ${document.product.pageCount} pages but the document contains ${pageCount}.`,
    });
  }

  const productMatchesSize =
    document.product.trimWidthMm === size.trimWidthMm &&
    document.product.trimHeightMm === size.trimHeightMm &&
    document.product.bleedMm === size.bleedMm &&
    document.product.safeMm === size.safeMm &&
    document.product.gutterMm === size.gutterMm;
  if (!productMatchesSize) {
    issues.push({
      path: "product",
      code: "size-rules-mismatch",
      message: "Trim, bleed, safe and gutter values do not match the selected size rules.",
    });
  }

  if (document.cover.kind !== "cover") {
    issues.push({
      path: "cover.kind",
      code: "invalid-cover",
      message: "The cover must use kind cover.",
    });
  }
  if (document.cover.pages.length !== 3) {
    issues.push({
      path: "cover.pages",
      code: "cover-pages",
      message: "A cover must have back, spine and front pages.",
    });
  }

  const wrap = coverWrapMm(
    {
      size: document.product.size,
      binding: document.product.binding,
      pageCount,
    },
    rules,
  );
  const declaredSpine = document.cover.spineWidthMm ?? 0;
  if (Math.abs(declaredSpine - wrap.spineMm) > 0.01) {
    issues.push({
      path: "cover.spineWidthMm",
      code: "spine-mismatch",
      message: `Spine is ${wrap.spineMm.toFixed(2)} mm for ${pageCount} pages; the document declares ${declaredSpine.toFixed(2)} mm.`,
    });
  }

  document.spreads.forEach((spread, index) => {
    if (spread.kind !== "interior") {
      issues.push({
        path: `spreads.${index}.kind`,
        code: "invalid-spread",
        message: "Only the dedicated cover may use cover kind.",
      });
    }
    if (binding.pageModel === "single" && spread.pages.length !== 1) {
      issues.push({
        path: `spreads.${index}.pages`,
        code: "page-model",
        message: "Wire-O books use single pages.",
      });
    }
    if (binding.pageModel !== "single" && spread.pages.length !== expectedPages) {
      issues.push({
        path: `spreads.${index}.pages`,
        code: "page-model",
        message: `${binding.label} spreads need ${expectedPages} pages.`,
      });
    }
  });

  const pages = [...document.cover.pages, ...document.spreads.flatMap((spread) => spread.pages)];
  issues.push(...duplicateIds(pages, "pages"));
  issues.push(...duplicateIds(document.spreads, "spreads"));

  const allElements = [document.cover, ...document.spreads].flatMap((spread) =>
    spread.elements.map((element) => ({ element, spreadId: spread.id })),
  );
  issues.push(
    ...duplicateIds(
      allElements.map((entry) => entry.element),
      "elements",
    ),
  );

  for (const spread of [document.cover, ...document.spreads]) {
    const zValues = new Set<number>();
    for (const element of spread.elements) {
      if (zValues.has(element.z)) {
        issues.push({
          path: `${spread.id}.elements`,
          code: "duplicate-z",
          message: `Element z-order ${element.z} is used more than once.`,
        });
      }
      zValues.add(element.z);

      if (element.type === "photo-frame" && element.photoId) {
        if (!document.assets[element.photoId]) {
          issues.push({
            path: `${spread.id}.elements.${element.id}.photoId`,
            code: "missing-photo",
            message: `Photo ${element.photoId} is not in the document asset manifest.`,
          });
        }
      }

      if (element.type === "text") {
        // eslint-disable-next-line no-control-regex
        if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(element.content)) {
          issues.push({
            path: `${spread.id}.elements.${element.id}.content`,
            code: "unsafe-text",
            message: "Text contains control characters.",
          });
        }
        if (element.content.length > 2000) {
          issues.push({
            path: `${spread.id}.elements.${element.id}.content`,
            code: "text-too-long",
            message: "Text is limited to 2,000 characters.",
          });
        }
      }
    }
  }

  for (const [key, asset] of Object.entries(document.assets)) {
    if (key !== asset.photoId) {
      issues.push({
        path: `assets.${key}`,
        code: "asset-key-mismatch",
        message: "Asset keys must equal the photo id.",
      });
    }
  }

  return issues;
}

export function assertDocument(
  document: unknown,
  rules: ProductRules = defaultProductRules,
): asserts document is PhotoBookDocument {
  const issues = validateDocument(document, rules);
  if (issues.length > 0) throw new DocumentValidationError(issues);
}

export function documentSizeBytes(document: PhotoBookDocument): number {
  return new TextEncoder().encode(JSON.stringify(document)).byteLength;
}

export function assertDocumentSize(document: PhotoBookDocument): void {
  const bytes = documentSizeBytes(document);
  if (bytes > DOCUMENT_MAX_BYTES) {
    throw new DocumentValidationError([
      {
        path: "document",
        code: "document-too-large",
        message: `The document is ${(bytes / 1_000_000).toFixed(2)} MB; the limit is 5 MB.`,
      },
    ]);
  }
}
