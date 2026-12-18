import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import type { ProductConfig } from "@photobook/projects";

import { adaptationSampleDocument } from "../src/adaptation-fixtures";
import {
  adaptDocument,
  adaptDocumentToConfig,
  productFromConfig,
  type PhotoBookDocument,
} from "../src/index";

const config = (size: string): ProductConfig => ({
  size,
  binding: "hardcover",
  cover: "softcover",
  pageCount: 4,
});

const scenarios: Record<string, { document: PhotoBookDocument; report: unknown }> = {};

const uniform = adaptDocumentToConfig(adaptationSampleDocument(), config("27x27"));
scenarios["uniform-27x27"] = { document: uniform.document, report: uniform.report };

const constraint = adaptDocumentToConfig(adaptationSampleDocument(), config("a5"));
scenarios["constraint-a5"] = { document: constraint.document, report: constraint.report };

const relayoutSource = adaptationSampleDocument();
const right = relayoutSource.spreads[0]!.elements.find((element) => element.id === "photo-right")!;
right.x = 300;
right.y = 20;
right.w = 80;
right.h = 100;
right.resizeConstraints = {
  minWidthMm: 140,
  preserveAspectRatio: false,
  allowScale: true,
  allowRelayout: true,
  anchor: "center",
};
relayoutSource.spreads[0]!.layoutId = "spread-2-1";
const relayout = adaptDocumentToConfig(relayoutSource, config("a5"), {
  layoutId: "spread-2-1",
});
scenarios["relayout-a5"] = { document: relayout.document, report: relayout.report };

const spineTarget = productFromConfig(config("27x27"));
spineTarget.spineWidthMm = 26;
const spine = adaptDocument(adaptationSampleDocument(), spineTarget);
scenarios["cover-spine-26mm"] = { document: spine.document, report: spine.report };

const target = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../src/__fixtures__/adaptation/goldens.json",
);
mkdirSync(dirname(target), { recursive: true });
writeFileSync(target, `${JSON.stringify({ version: 1, scenarios }, null, 2)}\n`);
process.stdout.write(`Wrote ${target}\n`);
