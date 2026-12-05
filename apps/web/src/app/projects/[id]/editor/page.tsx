import type { Metadata } from "next";

import { EditorRoot } from "@/components/editor/editor-root";

export const metadata: Metadata = {
  title: "Editor",
  robots: { index: false, follow: false },
};

export default async function EditorPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <EditorRoot projectId={id} />;
}
