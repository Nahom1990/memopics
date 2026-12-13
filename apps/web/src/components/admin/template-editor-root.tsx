"use client";

import dynamic from "next/dynamic";

import type { AdminTemplateDetail, TemplateAsset } from "@/lib/admin-template-api";

const TemplateEditor = dynamic(
  () => import("./template-editor").then((module) => module.TemplateEditor),
  {
    ssr: false,
    loading: () => (
      <div className="fixed inset-0 z-[100] flex items-center justify-center bg-surface-warm">
        <p role="status" className="text-sm text-ink-700">
          Loading template editor…
        </p>
      </div>
    ),
  },
);

export function TemplateEditorRoot({
  template,
  role,
  assets,
}: {
  template: AdminTemplateDetail;
  role: "designer" | "admin";
  assets: TemplateAsset[];
}) {
  return <TemplateEditor template={template} role={role} assets={assets} />;
}
