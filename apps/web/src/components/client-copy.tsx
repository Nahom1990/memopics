"use client";

import { createContext, useCallback, useContext, useMemo, type ReactNode } from "react";

type MessageTree = Record<string, unknown>;
type CopyNamespace = Record<string, string>;

const ClientCopyContext = createContext<MessageTree>({});

export function ClientCopyProvider({
  messages,
  children,
}: {
  messages: MessageTree;
  children: ReactNode;
}) {
  return <ClientCopyContext.Provider value={messages}>{children}</ClientCopyContext.Provider>;
}

/**
 * Small client-side message reader. The catalogue is resolved by next-intl on
 * the server and passed down as plain data, so client components do not need to
 * ship the next-intl runtime just to read a handful of labels.
 */
export function useCopy(namespace: string) {
  const messages = useContext(ClientCopyContext);
  const copy = useMemo(() => (messages[namespace] ?? {}) as CopyNamespace, [messages, namespace]);
  return useCallback(
    (key: string, values?: Record<string, string | number>) => {
      let raw: unknown = copy[key];
      if (raw === undefined) {
        raw = key.split(".").reduce<unknown>((node, part) => {
          if (node && typeof node === "object" && part in (node as Record<string, unknown>)) {
            return (node as Record<string, unknown>)[part];
          }
          return undefined;
        }, copy);
      }
      let text = typeof raw === "string" ? raw : key;
      if (values) {
        text = text.replace(
          /\{(\w+),\s*plural,\s*one\s*\{([^}]*)\}\s*other\s*\{([^}]*)\}\}/g,
          (_match, name: string, one: string, other: string) => {
            const count = Number(values[name] ?? 0);
            return (count === 1 ? one : other).replaceAll("#", String(count));
          },
        );
        for (const [name, value] of Object.entries(values)) {
          text = text.replaceAll(`{${name}}`, String(value));
        }
      }
      return text;
    },
    [copy],
  );
}
