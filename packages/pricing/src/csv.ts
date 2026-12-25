import { pricingKeySchema, type PaperPrice, type PriceList, type PricingIssue } from "./model";
import { priceListSchema } from "./model";

export const PAPER_CSV_HEADER = [
  "paper_key",
  "paper_name",
  "gsm",
  "sort_order",
  "active",
  "size_key",
  "sheet_minor",
  "spread_minor",
] as const;

export class PricingCsvError extends Error {
  readonly issues: PricingIssue[];

  constructor(message: string, issues: PricingIssue[]) {
    super(message);
    this.name = "PricingCsvError";
    this.issues = issues;
  }
}

function csvField(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
}

function csvRow(values: string[]): string {
  return values.map(csvField).join(",");
}

function splitCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  const input = text.replace(/^\uFEFF/, "");

  for (let index = 0; index < input.length; index += 1) {
    const character = input[index]!;
    if (inQuotes) {
      if (character === '"') {
        if (input[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += character;
      }
      continue;
    }
    if (character === '"') {
      inQuotes = true;
    } else if (character === ",") {
      row.push(field);
      field = "";
    } else if (character === "\n" || character === "\r") {
      if (character === "\r" && input[index + 1] === "\n") index += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += character;
    }
  }

  if (inQuotes) {
    throw new PricingCsvError("CSV contains an unterminated quoted field.", [
      {
        code: "csv_unterminated_quote",
        severity: "error",
        path: "csv",
        message: "CSV contains an unterminated quoted field.",
      },
    ]);
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((entry) => entry.some((cell) => cell.length > 0));
}

function isNonNegativeInteger(value: string): boolean {
  return /^\d+$/.test(value) && Number.isSafeInteger(Number(value));
}

function errorIssue(code: string, path: string, message: string): PricingIssue {
  return { code, severity: "error", path, message };
}

export function exportPaperCsv(priceList: PriceList): string {
  const rows = [csvRow([...PAPER_CSV_HEADER])];
  for (const paper of priceList.papers) {
    const entries = Object.entries(paper.prices);
    if (entries.length === 0) {
      rows.push(
        csvRow([
          paper.key,
          paper.name,
          String(paper.gsm),
          String(paper.sortOrder),
          String(paper.active),
          "",
          "",
          "",
        ]),
      );
      continue;
    }
    for (const [sizeKey, price] of entries) {
      rows.push(
        csvRow([
          paper.key,
          paper.name,
          String(paper.gsm),
          String(paper.sortOrder),
          String(paper.active),
          sizeKey,
          String(price.sheetMinor),
          price.spreadMinor === null ? "" : String(price.spreadMinor),
        ]),
      );
    }
  }
  return `${rows.join("\n")}\n`;
}

export function parsePaperCsv(csv: string): PaperPrice[] {
  const rows = splitCsv(csv);
  if (rows.length === 0) {
    throw new PricingCsvError("CSV is empty.", [errorIssue("csv_empty", "csv", "CSV is empty.")]);
  }
  const header = rows[0]!;
  if (
    header.length !== PAPER_CSV_HEADER.length ||
    header.some((value, index) => value !== PAPER_CSV_HEADER[index])
  ) {
    throw new PricingCsvError(`CSV header must be ${PAPER_CSV_HEADER.join(",")}.`, [
      errorIssue(
        "csv_header_invalid",
        "csv.header",
        `CSV header must be ${PAPER_CSV_HEADER.join(",")}.`,
      ),
    ]);
  }

  const papers = new Map<string, PaperPrice>();
  const issues: PricingIssue[] = [];

  for (let index = 1; index < rows.length; index += 1) {
    const row = rows[index]!;
    const path = `csv.row.${index + 1}`;
    if (row.length !== PAPER_CSV_HEADER.length) {
      issues.push(
        errorIssue(
          "csv_column_count",
          path,
          `Row ${index + 1} must have ${PAPER_CSV_HEADER.length} columns.`,
        ),
      );
      continue;
    }
    const [paperKey, paperName, gsmRaw, sortOrderRaw, activeRaw, sizeKey, sheetRaw, spreadRaw] =
      row as [string, string, string, string, string, string, string, string];
    const keyParsed = pricingKeySchema.safeParse(paperKey);
    if (!keyParsed.success) {
      issues.push(
        errorIssue("csv_paper_key_invalid", `${path}.paper_key`, "Paper key is invalid."),
      );
    }
    if (paperName.trim().length === 0 || paperName.length > 120) {
      issues.push(
        errorIssue(
          "csv_paper_name_invalid",
          `${path}.paper_name`,
          "Paper name must be 1–120 characters.",
        ),
      );
    }
    const gsm = Number(gsmRaw);
    if (!Number.isInteger(gsm) || gsm < 40 || gsm > 1000) {
      issues.push(
        errorIssue("csv_gsm_invalid", `${path}.gsm`, "Paper weight must be 40–1000 gsm."),
      );
    }
    const sortOrder = Number(sortOrderRaw);
    if (!Number.isInteger(sortOrder) || sortOrder < 0 || sortOrder > 10_000) {
      issues.push(
        errorIssue(
          "csv_sort_order_invalid",
          `${path}.sort_order`,
          "Sort order must be an integer from 0 to 10000.",
        ),
      );
    }
    if (activeRaw !== "true" && activeRaw !== "false") {
      issues.push(
        errorIssue("csv_active_invalid", `${path}.active`, "Active must be true or false."),
      );
    }
    const active = activeRaw === "true";

    let sizePrice: PaperPrice["prices"][string] | null = null;
    if (sizeKey === "") {
      if (sheetRaw !== "" || spreadRaw !== "") {
        issues.push(
          errorIssue(
            "csv_size_missing",
            `${path}.size_key`,
            "A row with a price needs a size key; a paper with no sizes must leave price columns empty.",
          ),
        );
      }
    } else {
      if (sizeKey.length > 64) {
        issues.push(errorIssue("csv_size_invalid", `${path}.size_key`, "Size key is too long."));
      }
      if (!isNonNegativeInteger(sheetRaw)) {
        issues.push(
          errorIssue(
            "csv_sheet_minor_invalid",
            `${path}.sheet_minor`,
            "Sheet price must be a non-negative integer in santim.",
          ),
        );
      }
      let spreadMinor: number | null = null;
      if (spreadRaw !== "") {
        if (!isNonNegativeInteger(spreadRaw)) {
          issues.push(
            errorIssue(
              "csv_spread_minor_invalid",
              `${path}.spread_minor`,
              "Spread override price must be a non-negative integer in santim.",
            ),
          );
        } else {
          spreadMinor = Number(spreadRaw);
        }
      }
      if (isNonNegativeInteger(sheetRaw)) {
        sizePrice = { sheetMinor: Number(sheetRaw), spreadMinor };
      }
    }

    if (
      !keyParsed.success ||
      paperName.trim().length === 0 ||
      paperName.length > 120 ||
      !Number.isInteger(gsm) ||
      gsm < 40 ||
      gsm > 1000 ||
      !Number.isInteger(sortOrder) ||
      sortOrder < 0 ||
      sortOrder > 10_000 ||
      (activeRaw !== "true" && activeRaw !== "false") ||
      (sizeKey !== "" && sizePrice === null) ||
      (sizeKey === "" && (sheetRaw !== "" || spreadRaw !== ""))
    ) {
      continue;
    }

    const existing = papers.get(paperKey);
    if (existing) {
      if (
        existing.name !== paperName ||
        existing.gsm !== gsm ||
        existing.sortOrder !== sortOrder ||
        existing.active !== active
      ) {
        issues.push(
          errorIssue(
            "csv_paper_mismatch",
            path,
            `Paper ${paperKey} has inconsistent metadata across rows.`,
          ),
        );
        continue;
      }
    }
    const paper: PaperPrice = existing ?? {
      key: paperKey,
      name: paperName,
      gsm,
      active,
      sortOrder,
      prices: {},
    };
    if (!existing) papers.set(paperKey, paper);
    if (sizeKey !== "") {
      if (Object.hasOwn(paper.prices, sizeKey)) {
        issues.push(
          errorIssue(
            "csv_duplicate_size",
            `${path}.size_key`,
            `Paper ${paperKey} has duplicate price rows for ${sizeKey}.`,
          ),
        );
      } else {
        paper.prices[sizeKey] = sizePrice!;
      }
    }
  }

  if (issues.length > 0) {
    throw new PricingCsvError(issues[0]!.message, issues);
  }
  return [...papers.values()];
}

export function importPaperCsv(csv: string, base: PriceList): PriceList {
  const papers = parsePaperCsv(csv);
  const parsed = priceListSchema.safeParse({ ...base, papers });
  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) =>
      errorIssue("csv_document_invalid", issue.path.join(".") || "csv", issue.message),
    );
    throw new PricingCsvError(issues[0]!.message, issues);
  }
  return parsed.data;
}
