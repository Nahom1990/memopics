import { priceListSchema, type PriceList, type PricingSettings } from "./model";

/** Placeholder pricing is deliberately unreviewed until the owner confirms it. */
export const PLACEHOLDER_SIZE_KEYS = [
  "20x20",
  "8x10",
  "a5",
  "a4",
  "15x25",
  "20x28",
  "27x27",
  "28x20",
  "25x15",
  "a5-landscape",
  "a4-landscape",
  "a3-landscape",
  "a3",
  "40x40",
  "40x30",
] as const;

const PLACEHOLDER_SHEET_MINOR: Record<string, number> = {
  "20x20": 1500,
  "8x10": 1650,
  a5: 1200,
  a4: 1800,
  "15x25": 1400,
  "20x28": 1900,
  "27x27": 2300,
  "28x20": 2100,
  "25x15": 1900,
  "a5-landscape": 1250,
  "a4-landscape": 1850,
  "a3-landscape": 3800,
  a3: 3600,
  "40x40": 5200,
  "40x30": 4600,
};

export const PLACEHOLDER_PRICING_SETTINGS: PricingSettings = {
  currency: "ETB",
  locale: "en-ET",
  depositPercent: 75,
  balancePercent: 25,
  rounding: "none",
  pricesReviewed: false,
};

/**
 * The seeded placeholder document. A4 glossy is 20 ETB per sheet and 40 ETB
 * when a spread-priced binding (lay-flat) uses the optional spread override.
 * These are placeholders, not reviewed retail prices.
 */
export function placeholderPriceList(
  sizeKeys: readonly string[] = PLACEHOLDER_SIZE_KEYS,
): PriceList {
  const keys = sizeKeys.length > 0 ? [...sizeKeys] : [...PLACEHOLDER_SIZE_KEYS];
  const paper = (
    key: string,
    name: string,
    gsm: number,
    offsetMinor: number,
    sortOrder: number,
    spreadMultiplier: number | null = null,
  ) => ({
    key,
    name,
    gsm,
    active: true,
    sortOrder,
    prices: Object.fromEntries(
      keys.map((sizeKey) => {
        const sheetMinor = (PLACEHOLDER_SHEET_MINOR[sizeKey] ?? 1800) + offsetMinor;
        return [
          sizeKey,
          {
            sheetMinor,
            spreadMinor: spreadMultiplier === null ? null : sheetMinor * spreadMultiplier,
          },
        ];
      }),
    ),
  });

  return priceListSchema.parse({
    papers: [
      paper("matte", "Matte 170 gsm", 170, 0, 10),
      paper("glossy", "Glossy 170 gsm", 170, 200, 20, 2),
      paper("lustre", "Lustre 190 gsm", 190, 400, 30),
      paper("fine-art", "Fine art 250 gsm", 250, 1000, 40),
    ],
    bindings: [
      {
        key: "classic-hardcover",
        name: "Perfect-bound classic hardcover",
        projectBinding: "hardcover",
        baseFeeMinor: 25_000,
        usesSpreadPricing: false,
        minPages: 24,
        maxPages: 200,
        pageStep: 2,
        active: true,
        isDefault: true,
        sortOrder: 10,
      },
      {
        key: "wire-o",
        name: "Wire-O spiral",
        projectBinding: "wireo",
        baseFeeMinor: 18_000,
        usesSpreadPricing: false,
        minPages: 20,
        maxPages: 120,
        pageStep: 1,
        active: true,
        isDefault: true,
        sortOrder: 20,
      },
      {
        key: "layflat-standard",
        name: "Lay-flat binding",
        projectBinding: "layflat",
        baseFeeMinor: 40_000,
        usesSpreadPricing: true,
        minPages: 20,
        maxPages: 120,
        pageStep: 2,
        active: true,
        isDefault: true,
        sortOrder: 30,
      },
    ],
    covers: [
      {
        key: "softcover",
        name: "Soft cover",
        projectCover: "softcover",
        feeMinor: 12_000,
        active: true,
        isDefault: true,
        sortOrder: 10,
      },
      {
        key: "photo-wrap",
        name: "Printed hard cover",
        projectCover: "photo-wrap",
        feeMinor: 45_000,
        active: true,
        isDefault: true,
        sortOrder: 20,
      },
      {
        key: "linen",
        name: "Linen with window",
        projectCover: "linen",
        feeMinor: 65_000,
        active: true,
        isDefault: true,
        sortOrder: 30,
      },
    ],
    premiumBoard: {
      enabled: true,
      name: "Premium board pages",
      rateMinor: 1_200,
      basis: "per_page",
    },
    extras: [
      {
        key: "ribbon",
        name: "Ribbon bookmark",
        description: "A satin ribbon bound into the spine.",
        priceMinor: 5_000,
        basis: "per_book",
        active: true,
        sortOrder: 10,
      },
      {
        key: "gift-box",
        name: "Presentation gift box",
        description: "A rigid keepsake box for the finished book.",
        priceMinor: 15_000,
        basis: "per_book",
        active: true,
        sortOrder: 20,
      },
      {
        key: "endpapers",
        name: "Printed endpapers",
        description: "A custom pattern on the inside covers.",
        priceMinor: 3_500,
        basis: "per_book",
        active: true,
        sortOrder: 30,
      },
      {
        key: "foil-embossing",
        name: "Foil embossing",
        description: "A foil-stamped detail on the cover.",
        priceMinor: 1_200,
        basis: "per_page",
        active: true,
        sortOrder: 40,
      },
    ],
    settings: PLACEHOLDER_PRICING_SETTINGS,
  });
}
