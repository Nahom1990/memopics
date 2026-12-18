import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { format as formatMarkdown } from "prettier";
import sharp from "sharp";

import {
  adaptDocumentToConfig,
  coverGeometry,
  type DocumentElement,
  type PhotoBookDocument,
  type Spread,
} from "../packages/document/src/index";
import { adaptationSampleDocument } from "../packages/document/src/adaptation-fixtures";
import { getProductRules } from "../packages/projects/src/index";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const outputDir = resolve(root, "docs/screenshots/sizes-contact-sheet");
const reportDir = resolve(outputDir, "reports");

const canvasWidth = 1600;
const margin = 32;
const gap = 24;
const headerHeight = 112;
const coverPanelHeight = 430;
const spreadPanelHeight = 360;
const footerHeight = 180;
const canvasHeight =
  headerHeight + coverPanelHeight + gap + spreadPanelHeight + gap + footerHeight + margin;

const palette = ["#8fb3c9", "#d9a58f", "#9fbe8f", "#c7a6d6", "#e3c879", "#84bfb6", "#d58c9f"];

function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function colourFor(id: string): string {
  let hash = 0;
  for (let index = 0; index < id.length; index += 1) {
    hash = (hash * 31 + id.charCodeAt(index)) >>> 0;
  }
  return palette[hash % palette.length]!;
}

function backgroundFill(spread: Spread): string {
  return spread.background.type === "color" ? spread.background.color : "#f4eadc";
}

interface Panel {
  title: string;
  subtitle: string;
  svg: string;
}

interface RenderContext {
  document: PhotoBookDocument;
  panelX: number;
  panelY: number;
  panelW: number;
  panelH: number;
}

function panelFrame(context: RenderContext, panel: Panel): string {
  const { panelX, panelY, panelW, panelH } = context;
  return `
    <g>
      <rect x="${panelX}" y="${panelY}" width="${panelW}" height="${panelH}" rx="14" fill="#ffffff" stroke="#d8cfc4" stroke-width="1.5"/>
      <text x="${panelX + 18}" y="${panelY + 27}" font-size="18" font-weight="700" fill="#2f2924">${escapeXml(panel.title)}</text>
      <text x="${panelX + panelW - 18}" y="${panelY + 27}" font-size="13" text-anchor="end" fill="#6f6258">${escapeXml(panel.subtitle)}</text>
      ${panel.svg}
    </g>`;
}

function drawElement(
  element: DocumentElement,
  scale: number,
  originX: number,
  originY: number,
  spread: Spread,
  faceSafeById: Map<string, boolean | null>,
): string {
  const x = originX + element.x * scale;
  const y = originY + element.y * scale;
  const w = element.w * scale;
  const h = element.h * scale;
  const rotation = element.rotation ?? 0;

  if (element.type === "photo-frame") {
    const fill = colourFor(element.photoId ?? element.id);
    const faceSafe = faceSafeById.get(`${spread.id}:${element.id}`);
    const badge = faceSafe === true ? "face-safe ✓" : faceSafe === false ? "face risk !" : "";
    return `
      <g>
        <rect x="${x}" y="${y}" width="${Math.max(1, w)}" height="${Math.max(1, h)}" fill="${fill}" stroke="#2f2924" stroke-width="1.6"/>
        <rect x="${x + Math.min(w, h) * 0.08}" y="${y + Math.min(w, h) * 0.08}" width="${Math.max(0, w - Math.min(w, h) * 0.16)}" height="${Math.max(0, h - Math.min(w, h) * 0.16)}" fill="none" stroke="#ffffff" stroke-opacity="0.45" stroke-dasharray="5 4" stroke-width="1"/>
        <text x="${x + w / 2}" y="${y + h / 2 - (badge ? 5 : 0)}" text-anchor="middle" dominant-baseline="middle" font-size="${Math.max(10, Math.min(18, Math.min(w, h) * 0.12))}" font-weight="700" fill="#1f2937">${escapeXml(element.photoId ?? element.id)}</text>
        ${
          badge
            ? `<text x="${x + w / 2}" y="${y + h / 2 + 11}" text-anchor="middle" font-size="${Math.max(9, Math.min(13, Math.min(w, h) * 0.09))}" fill="${faceSafe === true ? "#14532d" : "#991b1b"}">${badge}</text>`
            : ""
        }
      </g>`;
  }

  if (element.type === "text") {
    const fontSize = Math.max(7, Math.min(60, element.style.fontSizePt * 0.3528 * scale * 2.2));
    const centreX = x + w / 2;
    const centreY = y + h / 2;
    const content =
      element.content.length > 30 ? `${element.content.slice(0, 29)}…` : element.content;
    return `
      <g transform="rotate(${rotation} ${centreX} ${centreY})">
        <rect x="${x}" y="${y}" width="${Math.max(1, w)}" height="${Math.max(1, h)}" fill="none" stroke="#7c6e62" stroke-opacity="0.35" stroke-dasharray="4 3"/>
        <text x="${centreX}" y="${centreY}" text-anchor="middle" dominant-baseline="middle" font-size="${fontSize}" font-weight="600" fill="${element.style.color}">${escapeXml(content)}</text>
      </g>`;
  }

  if (element.type === "shape") {
    if (element.shape === "ellipse") {
      return `<ellipse cx="${x + w / 2}" cy="${y + h / 2}" rx="${Math.max(1, w / 2)}" ry="${Math.max(1, h / 2)}" fill="${element.fill}" fill-opacity="${element.opacity}" stroke="${element.stroke}" stroke-width="${Math.max(1, element.strokeWidthMm * scale)}"/>`;
    }
    return `<rect x="${x}" y="${y}" width="${Math.max(1, w)}" height="${Math.max(1, h)}" rx="${element.radiusMm * scale}" fill="${element.fill}" fill-opacity="${element.opacity}" stroke="${element.stroke}" stroke-width="${Math.max(1, element.strokeWidthMm * scale)}"/>`;
  }

  if (element.type === "qr-code") {
    const cell = Math.max(3, Math.min(w, h) / 9);
    let cells = "";
    for (let row = 0; row < 7; row += 1) {
      for (let column = 0; column < 7; column += 1) {
        if ((row * 3 + column * 5 + row * column) % 2 === 0) {
          cells += `<rect x="${x + column * cell}" y="${y + row * cell}" width="${cell}" height="${cell}" fill="${element.foreground}"/>`;
        }
      }
    }
    return `<g><rect x="${x}" y="${y}" width="${Math.max(1, w)}" height="${Math.max(1, h)}" fill="${element.background}" stroke="#2f2924"/>${cells}</g>`;
  }

  return `
    <g>
      <rect x="${x}" y="${y}" width="${Math.max(1, w)}" height="${Math.max(1, h)}" rx="${Math.min(w, h) * 0.18}" fill="${element.tint ?? "#f4c95d"}" stroke="#2f2924" stroke-width="1.4"/>
      <text x="${x + w / 2}" y="${y + h / 2}" text-anchor="middle" dominant-baseline="middle" font-size="${Math.max(9, Math.min(16, h * 0.3))}" fill="#2f2924">${escapeXml(element.assetId)}</text>
    </g>`;
}

function renderCoverPanel(
  document: PhotoBookDocument,
  panelX: number,
  panelY: number,
  panelW: number,
  panelH: number,
  faceSafeById: Map<string, boolean | null>,
): Panel {
  const geometry = coverGeometry(document);
  const top = panelY + 42;
  const availableW = panelW - 32;
  const availableH = panelH - 58;
  const scale = Math.min(availableW / geometry.widthMm, availableH / geometry.heightMm);
  const originX = panelX + (panelW - geometry.widthMm * scale) / 2;
  const originY = top + (availableH - geometry.heightMm * scale) / 2;
  const rect = (input: { x: number; y: number; width: number; height: number }): string =>
    `x="${originX + input.x * scale}" y="${originY + input.y * scale}" width="${input.width * scale}" height="${input.height * scale}"`;
  const zones = [geometry.backRect, geometry.spineRect, geometry.frontRect]
    .map((zone) => {
      const x = originX + zone.x * scale;
      const y = originY + zone.y * scale;
      const w = zone.width * scale;
      const h = zone.height * scale;
      const centreX = x + w / 2;
      return `
        <rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#fffaf4" stroke="#2f2924" stroke-width="1.5"/>
        <text x="${centreX}" y="${y - 6}" text-anchor="middle" font-size="11" fill="#6f6258">${
          zone.width === geometry.spineWidthMm
            ? "spine"
            : centreX < originX + (geometry.widthMm * scale) / 2
              ? "back"
              : "front"
        }</text>`;
    })
    .join("");
  const trimX = originX + geometry.backRect.x * scale;
  const trimY = originY + geometry.backRect.y * scale;
  const trimW = (geometry.backRect.width * 2 + geometry.spineWidthMm) * scale;
  const trimH = geometry.backRect.height * scale;
  const safe = geometry.safeMm * scale;
  const elements = document.cover.elements
    .map((element) => drawElement(element, scale, originX, originY, document.cover, faceSafeById))
    .join("");
  const svg = `
    <g>
      <rect ${rect({ x: 0, y: 0, width: geometry.widthMm, height: geometry.heightMm })} fill="#e9e0d5" stroke="#9b8e82" stroke-dasharray="7 5"/>
      ${zones}
      <rect x="${trimX}" y="${trimY}" width="${trimW}" height="${trimH}" fill="none" stroke="#2563eb" stroke-width="1"/>
      <rect x="${trimX + safe}" y="${trimY + safe}" width="${Math.max(0, trimW - safe * 2)}" height="${Math.max(0, trimH - safe * 2)}" fill="none" stroke="#0f766e" stroke-dasharray="4 4" stroke-width="1"/>
      ${elements}
    </g>`;
  return {
    title: "Cover wrap",
    subtitle: `trim ${document.product.trimWidthMm}×${document.product.trimHeightMm} mm · spine ${geometry.spineWidthMm} mm · wrap ${Math.round(geometry.widthMm * 10) / 10}×${Math.round(geometry.heightMm * 10) / 10} mm`,
    svg,
  };
}

function renderSpreadPanel(
  spread: Spread,
  spreadIndex: number,
  document: PhotoBookDocument,
  panelX: number,
  panelY: number,
  panelW: number,
  panelH: number,
  faceSafeById: Map<string, boolean | null>,
): Panel {
  const pages = Math.max(1, spread.pages.length);
  const spreadWidth = document.product.trimWidthMm * pages;
  const spreadHeight = document.product.trimHeightMm;
  const top = panelY + 42;
  const availableW = panelW - 32;
  const availableH = panelH - 58;
  const scale = Math.min(availableW / spreadWidth, availableH / spreadHeight);
  const originX = panelX + (panelW - spreadWidth * scale) / 2;
  const originY = top + (availableH - spreadHeight * scale) / 2;
  const widthPx = spreadWidth * scale;
  const heightPx = spreadHeight * scale;
  const safe = document.product.safeMm * scale;
  const foldLines =
    pages > 1
      ? Array.from({ length: pages - 1 }, (_, index) => {
          const x = originX + ((index + 1) * spreadWidth * scale) / pages;
          return `<line x1="${x}" y1="${originY}" x2="${x}" y2="${originY + heightPx}" stroke="#b91c1c" stroke-width="1.2" stroke-dasharray="6 4"/>`;
        }).join("")
      : "";
  const pageLines = Array.from({ length: pages }, (_, index) => {
    const x = originX + (index * spreadWidth * scale) / pages;
    return `<rect x="${x}" y="${originY}" width="${(spreadWidth * scale) / pages}" height="${heightPx}" fill="none" stroke="#9b8e82" stroke-width="0.8"/>`;
  }).join("");
  const elements = spread.elements
    .map((element) => drawElement(element, scale, originX, originY, spread, faceSafeById))
    .join("");
  const svg = `
    <g>
      <rect x="${originX}" y="${originY}" width="${widthPx}" height="${heightPx}" fill="${backgroundFill(spread)}" stroke="#2f2924" stroke-width="1.5"/>
      ${pageLines}
      <rect x="${originX + safe}" y="${originY + safe}" width="${Math.max(0, widthPx - safe * 2)}" height="${Math.max(0, heightPx - safe * 2)}" fill="none" stroke="#0f766e" stroke-dasharray="4 4" stroke-width="1"/>
      ${foldLines}
      ${elements}
    </g>`;
  return {
    title: `Interior spread ${spreadIndex + 1}`,
    subtitle: `${spreadWidth}×${spreadHeight} mm · ${pages} page${pages === 1 ? "" : "s"}${spread.layoutId ? ` · ${spread.layoutId}` : ""}`,
    svg,
  };
}

function renderContactSheetSvg(
  document: PhotoBookDocument,
  options: {
    sizeLabel: string;
    sizeKey: string;
    tier: string | null;
    score: number;
    qualityLabel: string;
    warnings: number;
    errors: number;
    issues: string[];
    selectedLayouts: string[];
    faceSafeById: Map<string, boolean | null>;
  },
): string {
  const usableWidth = canvasWidth - margin * 2;
  const coverPanel: Panel = renderCoverPanel(
    document,
    margin,
    headerHeight,
    usableWidth,
    coverPanelHeight,
    options.faceSafeById,
  );
  const spreadWidth = (usableWidth - gap) / 2;
  const spreads = document.spreads.slice(0, 2);
  const spreadPanels = spreads.map((spread, index) =>
    renderSpreadPanel(
      spread,
      index,
      document,
      margin + index * (spreadWidth + gap),
      headerHeight + coverPanelHeight + gap,
      spreadWidth,
      spreadPanelHeight,
      options.faceSafeById,
    ),
  );
  const footerY = headerHeight + coverPanelHeight + gap + spreadPanelHeight + gap;
  const issueLines = options.issues.slice(0, 7);

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${canvasWidth}" height="${canvasHeight}" viewBox="0 0 ${canvasWidth} ${canvasHeight}">
  <rect width="${canvasWidth}" height="${canvasHeight}" fill="#f7f2eb"/>
  <g font-family="DejaVu Sans, Arial, sans-serif">
    <text x="${margin}" y="44" font-size="30" font-weight="800" fill="#231f1c">${escapeXml(options.sizeLabel)} — adaptation contact sheet</text>
    <text x="${margin}" y="70" font-size="15" fill="#5f544b">Enabled size key: ${escapeXml(options.sizeKey)} · tier: ${escapeXml(options.tier ?? "none")} · quality: ${options.score}/100 (${escapeXml(options.qualityLabel)}) · warnings ${options.warnings} · errors ${options.errors}</text>
    <text x="${margin}" y="92" font-size="13" fill="#6f6258">Layouts: ${escapeXml(options.selectedLayouts.length > 0 ? options.selectedLayouts.join(", ") : "source layouts retained")} · Guides: red fold, teal safe margin, blue trim, dotted bleed. Photo/face marks use synthetic sample assets.</text>
    ${panelFrame(
      {
        document,
        panelX: margin,
        panelY: headerHeight,
        panelW: usableWidth,
        panelH: coverPanelHeight,
      },
      coverPanel,
    )}
    ${spreadPanels
      .map((panel, index) =>
        panelFrame(
          {
            document,
            panelX: margin + index * (spreadWidth + gap),
            panelY: headerHeight + coverPanelHeight + gap,
            panelW: spreadWidth,
            panelH: spreadPanelHeight,
          },
          panel,
        ),
      )
      .join("")}
    ${
      spreads.length < document.spreads.length
        ? `<text x="${canvasWidth - margin}" y="${footerY - 8}" text-anchor="end" font-size="13" fill="#6f6258">Showing 2 of ${document.spreads.length} interior spreads.</text>`
        : ""
    }
    <rect x="${margin}" y="${footerY}" width="${usableWidth}" height="${footerHeight - 16}" rx="12" fill="#fffaf4" stroke="#d8cfc4"/>
    <text x="${margin + 18}" y="${footerY + 26}" font-size="16" font-weight="700" fill="#2f2924">Adaptation issues</text>
    ${
      issueLines.length === 0
        ? `<text x="${margin + 18}" y="${footerY + 50}" font-size="13" fill="#14532d">No issues. All elements, faces and margins adapted within constraints.</text>`
        : issueLines
            .map(
              (line, index) =>
                `<text x="${margin + 18}" y="${footerY + 50 + index * 17}" font-size="12.5" fill="#4b4038">• ${escapeXml(line)}</text>`,
            )
            .join("")
    }
    <text x="${canvasWidth - margin - 18}" y="${footerY + footerHeight - 38}" text-anchor="end" font-size="11.5" fill="#6f6258">Generated deterministically by pnpm adapt:contact-sheet · synthetic sample photos and layout metadata only</text>
  </g>
</svg>`;
}

const output: Array<{
  key: string;
  label: string;
  image: string;
  report: string;
  tier: string | null;
  status: string;
  quality: number;
  warnings: number;
  errors: number;
  faceSafe: string;
  sha256: string;
}> = [];

const rules = getProductRules();
const enabledSizes = rules.sizes.filter(
  (size) => size.enabled && size.allowedBindings.includes("hardcover"),
);

await mkdir(reportDir, { recursive: true });

for (const size of enabledSizes) {
  const sample = adaptationSampleDocument();
  const result = adaptDocumentToConfig(sample, {
    size: size.key,
    binding: "hardcover",
    cover: "softcover",
    pageCount: sample.product.pageCount,
  });
  const faceSafeById = new Map<string, boolean | null>();
  for (const entry of result.report.elements) {
    faceSafeById.set(`${entry.spreadId}:${entry.elementId}`, entry.faceSafe);
  }
  const issues = result.report.issues.map(
    (issue) => `[${issue.severity}] ${issue.code}: ${issue.message}`,
  );
  const svg = renderContactSheetSvg(result.document, {
    sizeLabel: size.displayName,
    sizeKey: size.key,
    tier: result.report.tier,
    score: result.report.quality.score,
    qualityLabel: result.report.quality.label,
    warnings: result.report.quality.warnings,
    errors: result.report.quality.errors,
    issues,
    selectedLayouts: result.report.selectedLayoutIds,
    faceSafeById,
  });
  const png = await sharp(Buffer.from(svg)).png().toBuffer();
  const imageFile = `${size.key}.png`;
  const reportFile = `reports/${size.key}.json`;
  await writeFile(resolve(outputDir, imageFile), png);
  const attribution = {
    generator: "scripts/adapt-contact-sheet.mts",
    sampleDocument: "packages/document/src/adaptation-fixtures.ts#adaptationSampleDocument",
    sampleAssets: Object.values(sample.assets).map((asset) => ({
      id: asset.photoId,
      widthPx: asset.widthPx,
      heightPx: asset.heightPx,
      source: "synthetic fixture asset, no external photograph",
      faceBoxes: asset.faceBoxes ?? [],
    })),
    layouts: {
      package: "@photobook/layout",
      selectedIds: result.report.selectedLayoutIds,
      source: "workspace layout library",
    },
    fonts: {
      embedded: [],
      diagnosticLabels: "system sans-serif (DejaVu Sans/Arial fallback) in generated SVG",
    },
    notes:
      "Adaptation renders geometry and synthetic photo placeholders only; no customer media, licensed fonts or external photos are embedded.",
  };
  const reportPayload = {
    size: {
      key: size.key,
      label: size.label,
      displayName: size.displayName,
      trimWidthMm: size.trimWidthMm,
      trimHeightMm: size.trimHeightMm,
      orientation: size.orientation,
    },
    attribution,
    report: result.report,
  };
  await writeFile(resolve(outputDir, reportFile), `${JSON.stringify(reportPayload, null, 2)}\n`);
  const sha256 = createHash("sha256").update(png).digest("hex");
  output.push({
    key: size.key,
    label: size.displayName,
    image: imageFile,
    report: reportFile,
    tier: result.report.tier,
    status: result.report.status,
    quality: result.report.quality.score,
    warnings: result.report.quality.warnings,
    errors: result.report.quality.errors,
    faceSafe: `${result.report.metrics.faceSafeCount}/${result.report.metrics.faceCount}`,
    sha256,
  });
}

const indexJson = {
  generatedBy: "pnpm adapt:contact-sheet",
  generator: "scripts/adapt-contact-sheet.mts",
  count: output.length,
  entries: output,
};
await writeFile(resolve(outputDir, "index.json"), `${JSON.stringify(indexJson, null, 2)}\n`);
await writeFile(
  resolve(outputDir, "attribution.json"),
  `${JSON.stringify(
    {
      generatedBy: "pnpm adapt:contact-sheet",
      syntheticOnly: true,
      entries: output.map((entry) => ({
        key: entry.key,
        image: entry.image,
        report: entry.report,
        reportAttribution: entry.report,
      })),
    },
    null,
    2,
  )}\n`,
);
const tableRows = output
  .map(
    (entry) =>
      `| ${entry.label} | \`${entry.key}\` | ${entry.status} | ${entry.tier ?? "—"} | ${entry.quality} | ${entry.errors}/${entry.warnings} | ${entry.faceSafe} | [PNG](${entry.image}) · [report](${entry.report}) |`,
  )
  .join("\n");
const indexMarkdown = `# Size adaptation contact sheets\n\nGenerated by \`pnpm adapt:contact-sheet\` for every enabled size. Images use the synthetic adaptation fixture; attribution is in each report and [attribution.json](attribution.json).\n\n| Size | Key | Status | Tier | Quality | Errors/Warnings | Faces safe | Links |\n| --- | --- | --- | --- | --- | --- | --- | --- |\n${tableRows}\n`;
await writeFile(
  resolve(outputDir, "index.md"),
  await formatMarkdown(indexMarkdown, { parser: "markdown" }),
);

process.stdout.write(`Generated ${output.length} contact sheets in ${outputDir}\n`);
