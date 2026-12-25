"use client";

import { createContext, useContext, type ReactNode } from "react";

export interface EditorRuntime {
  mode: "project" | "production";
  backHref?: string;
  onOpenRevisions?: () => void;
  onOpenCustomerVersion?: () => void;
}

const EditorRuntimeContext = createContext<EditorRuntime>({ mode: "project" });

export function EditorRuntimeProvider({
  value,
  children,
}: {
  value: EditorRuntime;
  children: ReactNode;
}) {
  return <EditorRuntimeContext.Provider value={value}>{children}</EditorRuntimeContext.Provider>;
}

export function useEditorRuntime(): EditorRuntime {
  return useContext(EditorRuntimeContext);
}
