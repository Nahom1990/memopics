"use client";

/**
 * Compatibility entry point for older callers/tests. New code imports the
 * code-split viewer from `@/components/book-viewer/book-viewer` directly.
 */
export {
  BookViewer as BookPreview,
  type BookViewerProps as BookPreviewProps,
} from "@/components/book-viewer/book-viewer";
export { FitSpread, SpreadView } from "@/components/book-viewer/spread-view";
