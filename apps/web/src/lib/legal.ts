import legalContent from "../../../../content/legal.json";

export type LegalSlug = keyof typeof legalContent.pages;

export const legalNotice = legalContent.notice;
export const legalUpdated = legalContent.updated;
export const legalPages = legalContent.pages;

export function isLegalSlug(value: string): value is LegalSlug {
  return Object.prototype.hasOwnProperty.call(legalPages, value);
}
