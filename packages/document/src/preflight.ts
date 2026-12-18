import { coverGeometry, interiorGeometry, type CanvasGeometry, type RectMm } from "./units";
import { elementPlacement, rotatedElementBox, spreadClipRect } from "./clipping";
import { faceCropStatus, frameDpi, frameImageGeometry } from "./crop";
import { isPhotoFrame, type DocumentElement, type PhotoBookDocument, type Spread } from "./types";
import {
  getBinding,
  getProductRules,
  minimumSpineTextWidthMm,
  type ProductRules,
} from "@photobook/projects";
import { evaluateCombination } from "./printability";

export type PreflightSeverity = "critical" | "warning" | "info";

export interface PreflightIssue {
  id: string;
  code: string;
  severity: PreflightSeverity;
  message: string;
  /** Plain-language remedy shown under the issue. */
  remedy: string;
  path: string;
  spreadId?: string | undefined;
  pageIndex?: number | undefined;
  elementId?: string | undefined;
  photoId?: string | undefined;
  fixable: boolean;
  meta?: Record<string, string | number | boolean> | undefined;
}

export interface PreflightOptions {
  /** Minimum readable print size for text. */
  minTextPt: number;
  /** Flag a photo reused more than this many times. */
  maxDuplicateUses: number;
  /** Spine text is only allowed above this width. */
  minSpineTextWidthMm: number;
  requireCoverTitle: boolean;
  requireSpineText: boolean;
}

export const defaultPreflightOptions: PreflightOptions = {
  minTextPt: 7,
  maxDuplicateUses: 3,
  minSpineTextWidthMm: 6,
  requireCoverTitle: true,
  requireSpineText: false,
};

export interface PreflightSummary {
  critical: number;
  warning: number;
  info: number;
  total: number;
}

export interface OrderGateResult {
  allowed: boolean;
  requiresConfirmation: boolean;
  blockers: PreflightIssue[];
  warnings: PreflightIssue[];
  acknowledgedWarnings: PreflightIssue[];
}

const severityRank: Record<PreflightSeverity, number> = {
  critical: 0,
  warning: 1,
  info: 2,
};

function issueId(parts: Array<string | number | undefined>): string {
  return parts.filter((part) => part !== undefined && part !== "").join(":");
}

function inside(rect: RectMm, container: RectMm, epsilon = 0.01): boolean {
  return (
    rect.x >= container.x - epsilon &&
    rect.y >= container.y - epsilon &&
    rect.x + rect.width <= container.x + container.width + epsilon &&
    rect.y + rect.height <= container.y + container.height + epsilon
  );
}

function visualCenter(element: DocumentElement): { x: number; y: number } {
  const box = rotatedElementBox(element);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

function pageRectForElement(
  geometry: CanvasGeometry,
  element: DocumentElement,
  pageCount: number,
): { pageIndex: number; rect: RectMm } | null {
  const center = visualCenter(element);
  const centerX = center.x;
  const centerY = center.y;
  if (geometry.kind === "cover") {
    const index = geometry.pageRects.findIndex(
      (rect) =>
        centerX >= rect.x &&
        centerX <= rect.x + rect.width &&
        centerY >= rect.y &&
        centerY <= rect.y + rect.height,
    );
    return index >= 0 ? { pageIndex: index, rect: geometry.pageRects[index]! } : null;
  }
  const pageWidth = geometry.pageWidthMm;
  const index = Math.max(0, Math.min(pageCount - 1, Math.floor(centerX / pageWidth)));
  const rect = geometry.pageRects[index];
  return rect ? { pageIndex: index, rect } : null;
}

function safeRectForPage(
  geometry: CanvasGeometry,
  pageIndex: number,
  pageCount: number,
  rect: RectMm,
): RectMm {
  if (geometry.kind === "cover") {
    return {
      x: rect.x + geometry.safeMm,
      y: rect.y + geometry.safeMm,
      width: Math.max(0, rect.width - geometry.safeMm * 2),
      height: Math.max(0, rect.height - geometry.safeMm * 2),
    };
  }
  const gutter = geometry.gutterMm / 2;
  const leftInset = geometry.safeMm + (pageIndex > 0 ? gutter : 0);
  const rightInset = geometry.safeMm + (pageIndex < pageCount - 1 ? gutter : 0);
  return {
    x: rect.x + leftInset,
    y: rect.y + geometry.safeMm,
    width: Math.max(0, rect.width - leftInset - rightInset),
    height: Math.max(0, rect.height - geometry.safeMm * 2),
  };
}

function transformedFaceRects(
  document: PhotoBookDocument,
  element: DocumentElement & { type: "photo-frame" },
): RectMm[] {
  if (!element.photoId) return [];
  const asset = document.assets[element.photoId];
  if (!asset?.faceBoxes || asset.faceBoxes.length === 0) return [];
  const geometry = frameImageGeometry({
    imageWidthPx: asset.widthPx,
    imageHeightPx: asset.heightPx,
    frameWidth: element.w,
    frameHeight: element.h,
    crop: element.crop,
  });
  const cos = Math.cos(geometry.angleRadians);
  const sin = Math.sin(geometry.angleRadians);
  const projected = asset.faceBoxes.flatMap((face) => {
    const status = faceCropStatus(element.crop, [face]);
    if (!status.containsFace && !status.cutsFace) return [];
    const x = element.crop.flipX ? 1 - (face.x + face.w) : face.x;
    const y = element.crop.flipY ? 1 - (face.y + face.h) : face.y;
    const corners = [
      [x, y],
      [x + face.w, y],
      [x + face.w, y + face.h],
      [x, y + face.h],
    ] as const;
    const points = corners.map(([nx, ny]) => {
      const localX = geometry.imageX + nx * geometry.imageWidth;
      const localY = geometry.imageY + ny * geometry.imageHeight;
      return {
        x: element.x + element.w / 2 + geometry.offsetX + cos * localX - sin * localY,
        y: element.y + element.h / 2 + geometry.offsetY + sin * localX + cos * localY,
      };
    });
    const left = Math.min(...points.map((point) => point.x));
    const top = Math.min(...points.map((point) => point.y));
    const right = Math.max(...points.map((point) => point.x));
    const bottom = Math.max(...points.map((point) => point.y));
    return [{ x: left, y: top, width: right - left, height: bottom - top }];
  });
  return projected;
}

function allSpreads(document: PhotoBookDocument): Spread[] {
  return [document.cover, ...document.spreads];
}

function textHasContent(element: DocumentElement): boolean {
  return element.type === "text" && element.content.trim().length > 0;
}

function push(issues: PreflightIssue[], issue: Omit<PreflightIssue, "id"> & { id?: string }): void {
  issues.push({
    ...issue,
    id:
      issue.id ??
      issueId([
        issue.code,
        issue.spreadId,
        issue.pageIndex,
        issue.elementId ?? issue.photoId,
        issue.path,
      ]),
  });
}

export function preflight(
  document: PhotoBookDocument,
  rules: ProductRules = getProductRules(),
  optionsInput: Partial<PreflightOptions> = {},
): PreflightIssue[] {
  const options = {
    ...defaultPreflightOptions,
    minSpineTextWidthMm: minimumSpineTextWidthMm(rules),
    ...optionsInput,
  };
  const issues: PreflightIssue[] = [];
  const pageCount = document.spreads.reduce((sum, spread) => sum + spread.pages.length, 0);

  // Document snapshots remain valid after catalog edits, so only binding-level
  // consistency is checked here; live printability is reported separately.
  const catalogSize = rules.sizes.find((entry) => entry.key === document.product.size);
  const bindingRule = getBinding(document.product.binding, rules);
  const limits = document.product.bindingLimits?.[document.product.binding] ?? {
    minPages: bindingRule.minPages,
    maxPages: bindingRule.maxPages,
    pageStep: bindingRule.pageStep,
  };
  if (pageCount < limits.minPages) {
    push(issues, {
      code: "product-below_min_pages",
      severity: "critical",
      message: `${bindingRule.label} needs at least ${limits.minPages} pages.`,
      remedy: "Add pages until the book matches the binding minimum.",
      path: "product.pageCount",
      fixable: false,
    });
  }
  if (pageCount > limits.maxPages) {
    push(issues, {
      code: "product-above_max_pages",
      severity: "critical",
      message: `${bindingRule.label} supports up to ${limits.maxPages} pages.`,
      remedy: "Remove pages until the book matches the binding maximum.",
      path: "product.pageCount",
      fixable: false,
    });
  }
  if (pageCount % limits.pageStep !== 0) {
    push(issues, {
      code: "product-page_step",
      severity: "critical",
      message: `${bindingRule.label} pages must come in steps of ${limits.pageStep}.`,
      remedy: "Add or remove pages until the book matches the binding step.",
      path: "product.pageCount",
      fixable: false,
    });
  }

  const sizeSnapshot = catalogSize
    ? {
        ...catalogSize,
        trimWidthMm: document.product.trimWidthMm,
        trimHeightMm: document.product.trimHeightMm,
        bleedMm: document.product.bleedMm,
        safeMm: document.product.safeMm,
        gutterMm: document.product.gutterMm,
        coverTurnInMm: document.product.coverTurnInMm ?? catalogSize.coverTurnInMm,
        spineWidthMmByBinding: {
          ...catalogSize.spineWidthMmByBinding,
          ...(document.product.spineWidthMm === undefined
            ? {}
            : { [document.product.binding]: document.product.spineWidthMm }),
        },
        bindingLimits: {
          ...catalogSize.bindingLimits,
          ...(document.product.bindingLimits ?? {}),
        },
      }
    : null;
  const printability = sizeSnapshot
    ? evaluateCombination(sizeSnapshot, document.product.binding, document.product.coverType, rules)
    : null;
  if (printability && !printability.printable) {
    const detail = !printability.cover.printable
      ? printability.cover.status
      : printability.interior.status;
    push(issues, {
      code: "cover-wrap-too-large",
      severity: "critical",
      message: `${printability.sizeLabel} with ${printability.bindingLabel} cannot be printed: ${detail}.`,
      remedy: "Choose another size, binding or printer; ask staff to approve new equipment.",
      path: "product.coverWrap",
      fixable: false,
      meta: {
        size: printability.sizeKey,
        binding: printability.bindingKey,
        status: detail,
      },
    });
  }

  const coverGeometryValue = coverGeometry(document);
  const interiorGeometryValue = interiorGeometry(document);

  const duplicateUsage = new Map<string, number>();
  for (const spread of allSpreads(document)) {
    for (const element of spread.elements) {
      if (isPhotoFrame(element) && element.photoId) {
        duplicateUsage.set(element.photoId, (duplicateUsage.get(element.photoId) ?? 0) + 1);
      }
    }
  }

  for (const spread of allSpreads(document)) {
    const geometry = spread.kind === "cover" ? coverGeometryValue : interiorGeometryValue;
    const spreadPageCountForGeometry =
      geometry.kind === "cover" ? 3 : Math.max(1, geometry.pageRects.length);
    const printClip = spreadClipRect(document, spread, "preview");

    // Empty pages (interior only; the cover has its own rules below).
    if (spread.kind === "interior") {
      spread.pages.forEach((page, pageIndex) => {
        if (page.endPaper || page.locked) return;
        const rect =
          interiorGeometryValue.pageRects[
            Math.min(pageIndex, interiorGeometryValue.pageRects.length - 1)
          ];
        if (!rect) return;
        const occupied = spread.elements.some((element) => {
          const center = visualCenter(element);
          return (
            center.x >= rect.x &&
            center.x <= rect.x + rect.width &&
            center.y >= rect.y &&
            center.y <= rect.y + rect.height
          );
        });
        if (!occupied) {
          push(issues, {
            code: "empty-page",
            severity: "warning",
            message: `Page ${spreadPageCountForGeometry > 2 ? "in this spread" : String(pageIndex + 1)} is empty.`,
            remedy: "Add a photo, text or decoration, or remove the page.",
            path: `spreads.${document.spreads.indexOf(spread)}.pages.${pageIndex}`,
            spreadId: spread.id,
            pageIndex,
            fixable: false,
          });
        }
      });
    }

    for (const element of spread.elements) {
      const location = pageRectForElement(
        geometry,
        element,
        geometry.kind === "cover" ? 3 : geometry.pageRects.length,
      );
      const pageIndex = location?.pageIndex;
      const pageRect = location?.rect;
      const path = `${spread.id}.elements.${element.id}`;
      const elementBox = rotatedElementBox(element);
      const placement = elementPlacement(element, printClip);

      if (placement.placement === "completely-outside") {
        push(issues, {
          code: "element-completely-outside-page",
          severity: "warning",
          message: "An element is completely outside the printable page and will not print.",
          remedy: "Move it back onto the page or delete it.",
          path,
          spreadId: spread.id,
          pageIndex,
          elementId: element.id,
          fixable: true,
          meta: { visibleFraction: 0 },
        });
      } else if (placement.placement === "partly-outside") {
        push(issues, {
          code: "element-partly-outside-page",
          severity: "info",
          message: `Part of an element sits outside the printable page; ${Math.round(
            placement.visibleFraction * 100,
          )}% will print.`,
          remedy: "Move it inside the page or accept the intentional bleed.",
          path,
          spreadId: spread.id,
          pageIndex,
          elementId: element.id,
          fixable: true,
          meta: { visibleFraction: placement.visibleFraction },
        });
      }

      if (isPhotoFrame(element)) {
        if (!element.photoId) {
          push(issues, {
            code: "empty-photo-frame",
            severity: "critical",
            message: "A photo frame is empty.",
            remedy: "Add a photo, swap one in, or delete the frame.",
            path,
            spreadId: spread.id,
            pageIndex,
            elementId: element.id,
            fixable: false,
          });
        } else {
          const asset = document.assets[element.photoId];
          if (!asset) {
            push(issues, {
              code: "missing-photo",
              severity: "critical",
              message: "A photo used in the book is no longer available.",
              remedy: "Replace the missing photo or delete the frame.",
              path,
              spreadId: spread.id,
              pageIndex,
              elementId: element.id,
              photoId: element.photoId,
              fixable: false,
            });
          } else {
            const dpi = frameDpi({
              widthPx: asset.widthPx,
              heightPx: asset.heightPx,
              frameWidthMm: element.w,
              frameHeightMm: element.h,
              crop: element.crop,
              good: rules.dpi.good,
              caution: rules.dpi.caution,
            });
            const visibleNote =
              placement.visibleFraction < 0.5
                ? ` Only ${Math.round(placement.visibleFraction * 100)}% of the photo is visible; DPI uses the whole frame.`
                : "";
            if (dpi.status === "low") {
              push(issues, {
                code: "low-dpi",
                severity: "warning",
                message: `A photo prints at about ${dpi.dpi} DPI, below the ${rules.dpi.caution} DPI caution threshold.${visibleNote}`,
                remedy: "Make the frame larger, zoom out, or use a higher-resolution photo.",
                path,
                spreadId: spread.id,
                pageIndex,
                elementId: element.id,
                photoId: element.photoId,
                fixable: true,
                meta: { dpi: dpi.dpi, threshold: rules.dpi.caution },
              });
            } else if (dpi.status === "caution") {
              push(issues, {
                code: "caution-dpi",
                severity: "info",
                message: `A photo prints at about ${dpi.dpi} DPI. It will look acceptable but not crisp.${visibleNote}`,
                remedy: "Enlarge the frame or use a higher-resolution original if you have one.",
                path,
                spreadId: spread.id,
                pageIndex,
                elementId: element.id,
                photoId: element.photoId,
                fixable: true,
                meta: { dpi: dpi.dpi },
              });
            }
          }
        }
      }

      if (pageRect) {
        const safe = safeRectForPage(
          geometry,
          pageIndex ?? 0,
          geometry.kind === "cover" ? 3 : geometry.pageRects.length,
          pageRect,
        );
        if (element.type === "text") {
          if (!inside(elementBox, pageRect)) {
            push(issues, {
              code: "text-outside-trim",
              severity: "critical",
              message: "Text extends beyond the page edge and will be cut off in print.",
              remedy: "Move the text inside the trim, or make it smaller.",
              path,
              spreadId: spread.id,
              pageIndex,
              elementId: element.id,
              fixable: true,
            });
          } else if (!inside(elementBox, safe)) {
            push(issues, {
              code: "text-outside-safe",
              severity: "warning",
              message: "Text sits outside the safe margin and is close to the trimmed edge.",
              remedy: "Move the text inside the green safe guide.",
              path,
              spreadId: spread.id,
              pageIndex,
              elementId: element.id,
              fixable: true,
            });
          }
          if (element.style.fontSizePt < options.minTextPt) {
            push(issues, {
              code: "text-too-small",
              severity: "warning",
              message: `Text is ${element.style.fontSizePt} pt, below the ${options.minTextPt} pt readable minimum.`,
              remedy: "Increase the font size or shorten the text.",
              path,
              spreadId: spread.id,
              pageIndex,
              elementId: element.id,
              fixable: true,
              meta: { fontSizePt: element.style.fontSizePt },
            });
          }
        } else if (element.type !== "photo-frame") {
          if (!inside(elementBox, pageRect)) {
            push(issues, {
              code: "element-outside-trim",
              severity: "warning",
              message: "A decorative element extends beyond the page edge.",
              remedy: "Move it inside the trim, or leave it if the bleed is intentional.",
              path,
              spreadId: spread.id,
              pageIndex,
              elementId: element.id,
              fixable: true,
            });
          }
        }
      }

      if (
        spread.kind === "interior" &&
        document.product.binding === "hardcover" &&
        interiorGeometryValue.pagesPerSpread === 2
      ) {
        const fold = interiorGeometryValue.spreadWidthMm / 2;
        const crossesFold = (rect: RectMm) => rect.x < fold && rect.x + rect.width > fold;
        if (
          element.type === "text" &&
          (element.style.textStyle === "title" || element.style.textStyle === "subtitle") &&
          textHasContent(element) &&
          crossesFold(elementBox)
        ) {
          push(issues, {
            code: "text-crosses-fold",
            severity: "warning",
            message: "Important text crosses the centre fold and can disappear in the gutter.",
            remedy: "Move the text fully onto one page, or keep it outside the gutter guide.",
            path: `${path}.fold`,
            spreadId: spread.id,
            pageIndex,
            elementId: element.id,
            fixable: true,
            meta: { foldMm: fold },
          });
        }
        if (isPhotoFrame(element) && crossesFold(elementBox)) {
          const faces = transformedFaceRects(document, element);
          if (faces.some(crossesFold)) {
            push(issues, {
              code: "face-crosses-fold",
              severity: "warning",
              message: "A face crosses the centre fold and can fall into the gutter.",
              remedy: "Pan or crop the photo so the face sits on one side of the fold.",
              path: `${path}.faces.fold`,
              spreadId: spread.id,
              pageIndex,
              elementId: element.id,
              photoId: element.photoId ?? undefined,
              fixable: true,
              meta: { foldMm: fold },
            });
          }
        }
      }

      if (isPhotoFrame(element) && element.photoId) {
        const uses = duplicateUsage.get(element.photoId) ?? 0;
        if (uses > options.maxDuplicateUses) {
          push(issues, {
            code: "duplicate-photo",
            severity: "warning",
            message: `The same photo appears ${uses} times.`,
            remedy: "Swap in a different photo for variety.",
            path,
            spreadId: spread.id,
            pageIndex,
            elementId: element.id,
            photoId: element.photoId,
            fixable: true,
            meta: { uses, maximum: options.maxDuplicateUses },
          });
        }
      }
    }

    if (spread.elements.length === 0 && spread.kind === "cover") {
      push(issues, {
        code: "empty-cover",
        severity: "critical",
        message: "The cover is empty.",
        remedy: "Add a cover photo and a title.",
        path: "cover",
        spreadId: spread.id,
        fixable: false,
      });
    }
  }

  const cover = document.cover;
  const frontRect = coverGeometryValue.frontRect;
  const frontTitle = cover.elements.some((element) => {
    if (!textHasContent(element) || element.type !== "text") return false;
    if (element.style.textStyle !== "title") return false;
    const center = visualCenter(element);
    return center.x >= frontRect.x && center.x <= frontRect.x + frontRect.width;
  });
  if (options.requireCoverTitle && !frontTitle) {
    push(issues, {
      code: "missing-cover-title",
      severity: "critical",
      message: "The front cover has no title.",
      remedy: "Add a title text element to the front cover.",
      path: "cover.front.title",
      spreadId: cover.id,
      pageIndex: 2,
      fixable: false,
    });
  }

  const spineWidth = coverGeometryValue.spineRect.width;
  const spineTexts = cover.elements.filter((element) => {
    if (element.type !== "text" || !textHasContent(element)) return false;
    const center = visualCenter(element);
    return (
      center.x >= coverGeometryValue.spineRect.x &&
      center.x <= coverGeometryValue.spineRect.x + coverGeometryValue.spineRect.width
    );
  });
  if (spineTexts.length > 0 && spineWidth < options.minSpineTextWidthMm) {
    push(issues, {
      code: "spine-text-too-narrow",
      severity: "critical",
      message: `Spine text needs at least ${options.minSpineTextWidthMm} mm of spine; this spine is ${spineWidth.toFixed(1)} mm.`,
      remedy: "Remove the spine text or choose a wider spine setting for this binding.",
      path: "cover.spine.text",
      spreadId: cover.id,
      pageIndex: 1,
      elementId: spineTexts[0]?.id,
      fixable: true,
    });
  } else if (
    options.requireSpineText &&
    spineWidth >= options.minSpineTextWidthMm &&
    spineTexts.length === 0
  ) {
    push(issues, {
      code: "missing-spine-text",
      severity: "warning",
      message: "This spine is wide enough for the book title.",
      remedy: "Add the title to the spine, or accept the plain spine.",
      path: "cover.spine.text",
      spreadId: cover.id,
      pageIndex: 1,
      fixable: false,
    });
  }

  // Accent colours must remain valid theme tokens.
  if (document.theme.accentColors.length < 2 || document.theme.accentColors.length > 3) {
    push(issues, {
      code: "invalid-accent-colours",
      severity: "warning",
      message: "The theme needs two or three accent colours.",
      remedy: "Choose two or three accent colours in the theme panel.",
      path: "theme.accentColors",
      fixable: true,
    });
  }
  for (const [index, colour] of document.theme.accentColors.entries()) {
    if (!/^#[0-9a-f]{6}$/i.test(colour)) {
      push(issues, {
        code: "invalid-accent-colour",
        severity: "warning",
        message: `Accent colour ${index + 1} is not valid.`,
        remedy: "Re-pick the accent colour.",
        path: `theme.accentColors.${index}`,
        fixable: true,
      });
    }
  }

  return issues.sort(
    (left, right) =>
      severityRank[left.severity] - severityRank[right.severity] ||
      left.path.localeCompare(right.path),
  );
}

export function summarisePreflight(issues: PreflightIssue[]): PreflightSummary {
  return {
    critical: issues.filter((issue) => issue.severity === "critical").length,
    warning: issues.filter((issue) => issue.severity === "warning").length,
    info: issues.filter((issue) => issue.severity === "info").length,
    total: issues.length,
  };
}

/**
 * Order gate shared by the Phase 5 UI and the Phase 8 checkout flow.
 * Critical issues always block. Warnings need an explicit acknowledgement.
 */
export function orderGate(
  issues: PreflightIssue[],
  options: { allowWarnings?: boolean; acknowledgedWarningIds?: string[] } = {},
): OrderGateResult {
  const blockers = issues.filter((issue) => issue.severity === "critical");
  const warnings = issues.filter((issue) => issue.severity === "warning");
  const acknowledged = new Set(options.acknowledgedWarningIds ?? []);
  const acknowledgedWarnings = warnings.filter((issue) => acknowledged.has(issue.id));
  const unacknowledged = warnings.filter((issue) => !acknowledged.has(issue.id));
  const requiresConfirmation = unacknowledged.length > 0;
  return {
    allowed: blockers.length === 0 && (options.allowWarnings === true || !requiresConfirmation),
    requiresConfirmation,
    blockers,
    warnings: unacknowledged,
    acknowledgedWarnings,
  };
}
