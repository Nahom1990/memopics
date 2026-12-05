import type { StickerDefinition } from "./types";

export const stickers: StickerDefinition[] = [
  { id: "heart", label: "Heart", category: "marks", defaultColor: "#be185d" },
  { id: "star", label: "Star", category: "celebrate", defaultColor: "#f59e0b" },
  { id: "sun", label: "Sun", category: "nature", defaultColor: "#f59e0b" },
  { id: "leaf", label: "Leaf", category: "nature", defaultColor: "#2f6b4f" },
  { id: "flower", label: "Flower", category: "nature", defaultColor: "#be185d" },
  { id: "camera", label: "Camera", category: "travel", defaultColor: "#1f2937" },
  { id: "mountain", label: "Mountain", category: "travel", defaultColor: "#0f766e" },
  { id: "wave", label: "Wave", category: "travel", defaultColor: "#1d4ed8" },
  { id: "bolt", label: "Bolt", category: "marks", defaultColor: "#f59e0b" },
  { id: "smile", label: "Smile", category: "celebrate", defaultColor: "#b85c38" },
  { id: "arrow", label: "Arrow", category: "marks", defaultColor: "#1f2937" },
  { id: "cloud", label: "Cloud", category: "nature", defaultColor: "#64748b" },
];

export const stickerCategories = ["all", "marks", "nature", "travel", "celebrate"] as const;

const templates: Record<string, string> = {
  heart:
    '<path d="M50 84C20 64 8 46 8 30 8 16 19 8 31 8c8 0 15 4 19 11 4-7 11-11 19-11 12 0 23 8 23 22 0 16-12 34-42 54Z" fill="{{color}}"/>',
  star: '<path d="m50 6 12 27 29 3-22 20 6 29-25-15-25 15 6-29L9 36l29-3Z" fill="{{color}}"/>',
  sun: '<circle cx="50" cy="50" r="21" fill="{{color}}"/><g stroke="{{color}}" stroke-width="5" stroke-linecap="round"><path d="M50 7v13M50 80v13M7 50h13M80 50h13M20 20l9 9M71 71l9 9M80 20l-9 9M29 71l-9 9"/></g>',
  leaf: '<path d="M82 15C45 14 17 32 17 61c0 10 7 19 18 19 29 0 47-29 47-65Z" fill="{{color}}"/><path d="M25 82C38 60 53 45 74 31" stroke="#fffaf4" stroke-width="3" stroke-linecap="round" opacity=".75"/>',
  flower:
    '<g fill="{{color}}"><ellipse cx="50" cy="22" rx="14" ry="18"/><ellipse cx="50" cy="78" rx="14" ry="18"/><ellipse cx="22" cy="50" rx="18" ry="14"/><ellipse cx="78" cy="50" rx="18" ry="14"/></g><circle cx="50" cy="50" r="12" fill="#f5d0a9"/>',
  camera:
    '<rect x="10" y="28" width="80" height="56" rx="10" fill="{{color}}"/><path d="M33 28l6-10h22l6 10" fill="{{color}}"/><circle cx="50" cy="56" r="17" fill="#fffaf4"/><circle cx="50" cy="56" r="10" fill="{{color}}"/><circle cx="78" cy="40" r="3" fill="#f59e0b"/>',
  mountain:
    '<path d="M6 82 38 28l16 27 12-17 28 44Z" fill="{{color}}"/><path d="m38 28 8 14-7 4-6-7Z" fill="#fffaf4" opacity=".8"/><circle cx="77" cy="22" r="8" fill="#f59e0b"/>',
  wave: '<path d="M4 58c12-18 25-18 37 0s25 18 37 0 25-18 37 0v20c-12-18-25-18-37 0S53 96 41 78 16 60 4 78Z" fill="{{color}}"/>',
  bolt: '<path d="M56 4 18 55h27l-7 41 44-57H55Z" fill="{{color}}"/>',
  smile:
    '<circle cx="50" cy="50" r="40" fill="{{color}}"/><circle cx="36" cy="41" r="5" fill="#fffaf4"/><circle cx="64" cy="41" r="5" fill="#fffaf4"/><path d="M30 60c8 12 32 12 40 0" stroke="#fffaf4" stroke-width="5" stroke-linecap="round" fill="none"/>',
  arrow: '<path d="M10 46h55V28l27 22-27 22V54H10Z" fill="{{color}}"/>',
  cloud:
    '<path d="M24 74c-11 0-18-7-18-17 0-9 6-15 15-16 3-13 14-22 28-22 16 0 28 11 29 26 8 2 14 8 14 16 0 8-7 13-17 13Z" fill="{{color}}"/>',
};

export function stickerSvg(assetId: string, color?: string | null): string {
  const sticker = stickers.find((entry) => entry.id === assetId) ?? stickers[0]!;
  const safe = color && /^#[0-9a-f]{6}$/i.test(color) ? color : sticker.defaultColor;
  const body = (templates[sticker.id] ?? templates.heart!).replaceAll("{{color}}", safe);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100">${body}</svg>`;
}

export function stickerDataUrl(assetId: string, color?: string | null): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(stickerSvg(assetId, color))}`;
}

export function stickerById(assetId: string): StickerDefinition | undefined {
  return stickers.find((entry) => entry.id === assetId);
}
