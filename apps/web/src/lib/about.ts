import { z } from "zod";

const valueSchema = z.object({ title: z.string(), body: z.string() });
const teamMemberSchema = z.object({
  name: z.string(),
  role: z.string(),
  bio: z.string().optional(),
  imageUrl: z.string().optional(),
});

export const aboutSchema = z.object({
  title: z.string().optional(),
  intro: z.string().optional(),
  story: z.array(z.string()).default([]),
  vision: z.string().optional(),
  paragraphs: z.array(z.string()).default([]),
  values: z.array(valueSchema).default([]),
  teamNotice: z.string().optional(),
  team: z.array(teamMemberSchema).default([]),
});

export type AboutContent = z.infer<typeof aboutSchema>;

export function parseAbout(raw: Record<string, unknown>): AboutContent {
  return aboutSchema.parse(raw);
}
