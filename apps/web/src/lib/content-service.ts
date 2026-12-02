import "server-only";

import { z } from "zod";

import { serverApi } from "./api-server";

const faqItemSchema = z.object({
  question: z.string(),
  answer: z.string(),
});

const contentSchema = z.object({
  settings: z.record(z.string(), z.unknown()),
  faq: z.array(faqItemSchema),
  about: z.record(z.string(), z.unknown()),
});

export type ContentResponse = z.infer<typeof contentSchema>;
export type FaqItem = z.infer<typeof faqItemSchema>;

export async function fetchContent(): Promise<ContentResponse> {
  const { data, error, response } = await serverApi.GET("/v1/content");
  if (!response.ok || !data) {
    throw new Error(`Content API failed (${response.status}): ${JSON.stringify(error)}`);
  }
  return contentSchema.parse(data);
}

export async function fetchContentSettings(): Promise<Record<string, unknown>> {
  const { data, response } = await serverApi.GET("/v1/content/settings");
  if (!response.ok || !data) {
    throw new Error(`Settings API failed (${response.status})`);
  }
  return z.object({ settings: z.record(z.string(), z.unknown()) }).parse(data).settings;
}
