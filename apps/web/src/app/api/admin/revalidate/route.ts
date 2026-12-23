import { timingSafeEqual } from "node:crypto";

import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";

import { serverEnv } from "@/env";

function authorised(provided: string | null): boolean {
  if (!provided) return false;
  const expected = Buffer.from(serverEnv.AUTH_SECRET);
  const actual = Buffer.from(provided);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export async function POST(request: Request) {
  if (!authorised(request.headers.get("x-revalidate-secret"))) {
    return NextResponse.json({ error: "Unauthorised" }, { status: 401 });
  }
  let paths: unknown;
  try {
    const body = (await request.json()) as { paths?: unknown };
    paths = body.paths;
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  if (!Array.isArray(paths) || paths.length === 0 || paths.length > 20) {
    return NextResponse.json({ error: "paths must be a non-empty array" }, { status: 400 });
  }
  const revalidated: string[] = [];
  for (const path of paths) {
    if (typeof path !== "string" || !path.startsWith("/") || path.length > 500) continue;
    revalidatePath(path);
    revalidated.push(path);
  }
  return NextResponse.json({ revalidated });
}
