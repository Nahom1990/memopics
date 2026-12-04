import { defaultProductRules } from "@photobook/projects";
import type { Metadata } from "next";

import { ModeChoice } from "@/components/projects/mode-choice";

export const metadata: Metadata = {
  title: "How to create",
  robots: { index: false, follow: false },
};

export default async function ModePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ModeChoice projectId={id} minimum={defaultProductRules.upload.minPhotos} />;
}
