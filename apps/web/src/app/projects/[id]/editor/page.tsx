import type { Metadata } from "next";

import { EditorPlaceholder } from "@/components/projects/editor-placeholder";

export const metadata: Metadata = {
  title: "Editor",
  robots: { index: false, follow: false },
};

export default async function EditorPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <EditorPlaceholder projectId={id} />;
}
