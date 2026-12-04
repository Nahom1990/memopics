import { defaultProductRules } from "@photobook/projects";
import type { Metadata } from "next";

import { UploadFlow } from "@/components/upload/upload-flow";

export const metadata: Metadata = {
  title: "Add photos",
  robots: { index: false, follow: false },
};

export default async function UploadPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <UploadFlow
      projectId={id}
      rules={defaultProductRules}
      minimum={defaultProductRules.upload.minPhotos}
    />
  );
}
