import type { PatternDefinition } from "./types";

export const backgroundPatterns: PatternDefinition[] = [
  { id: "dots", label: "Quiet dots", category: "geometric" },
  { id: "stripes", label: "Fine stripes", category: "geometric" },
  { id: "grid", label: "Graph grid", category: "geometric" },
  { id: "checks", label: "Soft checks", category: "geometric" },
  { id: "waves", label: "Waves", category: "organic" },
  { id: "arches", label: "Arches", category: "organic" },
  { id: "confetti", label: "Confetti", category: "celebration" },
  { id: "grain", label: "Paper grain", category: "organic" },
];

function shapes(patternId: string, color: string): string {
  switch (patternId) {
    case "dots":
      return `<circle cx="10" cy="10" r="2.2" fill="${color}"/><circle cx="50" cy="10" r="2.2" fill="${color}"/><circle cx="30" cy="30" r="2.2" fill="${color}"/><circle cx="70" cy="30" r="2.2" fill="${color}"/><circle cx="10" cy="50" r="2.2" fill="${color}"/><circle cx="50" cy="50" r="2.2" fill="${color}"/><circle cx="30" cy="70" r="2.2" fill="${color}"/><circle cx="70" cy="70" r="2.2" fill="${color}"/>`;
    case "stripes":
      return `<path d="M-20 20 20-20M0 80 80 0M20 100 100 20M40 120 120 40M60 140 140 60" stroke="${color}" stroke-width="2"/>`;
    case "grid":
      return `<path d="M0 0H80M0 20H80M0 40H80M0 60H80M0 80H80M0 0V80M20 0V80M40 0V80M60 0V80M80 0V80" stroke="${color}" stroke-width="0.8"/>`;
    case "checks":
      return `<rect width="40" height="40" fill="${color}" opacity="0.5"/><rect x="40" y="40" width="40" height="40" fill="${color}" opacity="0.5"/>`;
    case "waves":
      return `<path d="M0 20C20 0 40 0 60 20S100 40 120 20M0 50C20 30 40 30 60 50S100 70 120 50M0 80C20 60 40 60 60 80S100 100 120 80" stroke="${color}" stroke-width="1.6" fill="none"/>`;
    case "arches":
      return `<path d="M0 80V40A20 20 0 0 1 40 40V80M40 80V40A20 20 0 0 1 80 40V80" stroke="${color}" stroke-width="1.4" fill="none"/>`;
    case "confetti":
      return `<circle cx="12" cy="16" r="2" fill="${color}"/><rect x="46" y="8" width="5" height="9" rx="1" fill="${color}" transform="rotate(18 48 12)"/><path d="M18 52l4 7h-8z" fill="${color}"/><rect x="58" y="48" width="8" height="3" rx="1.5" fill="${color}" transform="rotate(-24 62 50)"/><circle cx="36" cy="70" r="1.7" fill="${color}"/><path d="M70 24h6v6h-6z" fill="${color}" transform="rotate(12 73 27)"/>`;
    case "grain":
    default:
      return `<circle cx="8" cy="12" r="0.8" fill="${color}"/><circle cx="32" cy="6" r="0.7" fill="${color}"/><circle cx="58" cy="18" r="0.8" fill="${color}"/><circle cx="20" cy="34" r="0.7" fill="${color}"/><circle cx="48" cy="42" r="0.8" fill="${color}"/><circle cx="68" cy="56" r="0.7" fill="${color}"/><circle cx="12" cy="62" r="0.8" fill="${color}"/><circle cx="38" cy="72" r="0.7" fill="${color}"/>`;
  }
}

export function patternSvg(patternId: string, color = "#b85c38"): string {
  const safe = /^#[0-9a-f]{6}$/i.test(color) ? color : "#b85c38";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80" viewBox="0 0 80 80">${shapes(patternId, safe)}</svg>`;
}

export function patternDataUrl(patternId: string, color = "#b85c38"): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(patternSvg(patternId, color))}`;
}
