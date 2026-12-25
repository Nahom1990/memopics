"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import dynamic from "next/dynamic";
import { useState } from "react";

import { EditorFontFaces } from "./editor-font-faces";
import { EditorLoading } from "./editor-loading";

const EditorWorkspace = dynamic(
  () => import("./editor-workspace").then((module) => module.EditorWorkspace),
  {
    ssr: false,
    loading: () => <EditorLoading />,
  },
);

export function EditorRoot(
  props:
    | { projectId: string; productionOrderId?: undefined }
    | { productionOrderId: string; projectId?: undefined },
) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 30_000,
            refetchOnWindowFocus: false,
            retry: 1,
          },
        },
      }),
  );

  return (
    <QueryClientProvider client={client}>
      <EditorFontFaces />
      <EditorWorkspace {...props} />
    </QueryClientProvider>
  );
}
