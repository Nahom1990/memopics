import { createDatabase, documents, documentVersions } from "@photobook/db";

import {
  createStarterDocument,
  documentSchema,
  migrateDocument,
  type PhotoBookDocument,
} from "@photobook/document";
import { documentV0Fixture, documentV1Fixture } from "../../../packages/document/src/fixtures.ts";

interface GeometryFinding {
  source: string;
  documentId: string;
  elementId: string;
  issue: string;
}

const findings: GeometryFinding[] = [];
let documentsChecked = 0;
let elementsChecked = 0;

function geometrySignature(document: PhotoBookDocument) {
  return new Map(
    [document.cover, ...document.spreads].flatMap((spread) =>
      spread.elements.map((element) => [
        element.id,
        [element.x, element.y, element.w, element.h, element.rotation].join(":"),
      ]),
    ),
  );
}

function inspect(source: string, input: unknown, migrated = false): void {
  const raw = input as {
    id?: string;
    cover?: { elements?: Array<Record<string, unknown>> };
    spreads?: Array<{ elements?: Array<Record<string, unknown>> }>;
  };
  const rawElements = [
    ...(raw.cover?.elements ?? []),
    ...(raw.spreads ?? []).flatMap((spread) => spread.elements ?? []),
  ];
  for (const element of rawElements) {
    const id = String(element.id ?? "unknown");
    if (
      !Number.isFinite(element.x) ||
      !Number.isFinite(element.y) ||
      !Number.isFinite(element.w) ||
      !Number.isFinite(element.h) ||
      !Number.isFinite(element.rotation ?? 0) ||
      Number(element.w) <= 0 ||
      Number(element.h) <= 0
    ) {
      findings.push({
        source,
        documentId: String(raw.id ?? "unknown"),
        elementId: id,
        issue: "stored geometry is non-finite or non-positive",
      });
    }
    for (const field of ["scaleX", "scaleY", "scale", "transformScale"]) {
      if (field in element) {
        findings.push({
          source,
          documentId: String(raw.id ?? "unknown"),
          elementId: id,
          issue: `stored element contains hidden geometry field ${field}`,
        });
      }
    }
  }

  let document: PhotoBookDocument;
  try {
    document = migrateDocument(input);
  } catch (error) {
    findings.push({
      source,
      documentId: String(raw.id ?? "unknown"),
      elementId: "-",
      issue: `document does not migrate: ${(error as Error).message}`,
    });
    return;
  }
  documentsChecked += 1;
  const parsed = documentSchema.parse(document);
  const rawSignature = new Map(
    rawElements.map((element) => [
      String(element.id),
      [element.x, element.y, element.w, element.h, element.rotation ?? 0].join(":"),
    ]),
  );
  const signature = geometrySignature(parsed);
  for (const [id, geometry] of signature) {
    elementsChecked += 1;
    if (!migrated && rawSignature.has(id) && rawSignature.get(id) !== geometry) {
      findings.push({
        source,
        documentId: parsed.id,
        elementId: id,
        issue: `stored ${rawSignature.get(id)} differs from schema geometry ${geometry}`,
      });
    }
  }
}

for (const binding of ["layflat", "hardcover", "wireo"] as const) {
  for (const size of ["20x20", "8x10", "a5", "a4"] as const) {
    for (const pageCount of [4, 12, 24, 60]) {
      inspect(
        `starter/${binding}/${size}/${pageCount}`,
        createStarterDocument({
          projectId: "audit-project",
          title: "Geometry audit",
          config: {
            size,
            binding,
            cover: binding === "wireo" ? "softcover" : "photo-wrap",
            pageCount,
          },
          photos: [],
          now: "2026-12-09T00:00:00.000Z",
        }),
      );
    }
  }
}
inspect("fixture/v0", documentV0Fixture, true);
inspect("fixture/v1", documentV1Fixture, true);

const database = createDatabase(
  process.env.DATABASE_URL ?? "postgresql://luma:luma_dev@localhost:5432/luma",
);
try {
  const current = await database.db
    .select({ id: documents.id, document: documents.document })
    .from(documents);
  for (const row of current) inspect(`database/documents/${row.id}`, row.document);
  const versions = await database.db
    .select({
      id: documentVersions.id,
      documentId: documentVersions.documentId,
      document: documentVersions.document,
    })
    .from(documentVersions);
  for (const row of versions) {
    inspect(`database/versions/${row.documentId}/${row.id}`, row.document, true);
  }
  console.log(`Database scan: ${current.length} current documents, ${versions.length} versions.`);
} catch (error) {
  console.warn(`Database scan skipped: ${(error as Error).message}`);
} finally {
  await database.close();
}

console.log(`Checked ${documentsChecked} documents and ${elementsChecked} element rectangles.`);
if (findings.length > 0) {
  for (const finding of findings) {
    console.error(`${finding.source} ${finding.documentId} ${finding.elementId}: ${finding.issue}`);
  }
  process.exitCode = 1;
} else {
  console.log("No hidden scale fields, invalid rectangles or stored geometry mismatches found.");
}
