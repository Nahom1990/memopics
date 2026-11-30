import { createRequestId } from "@photobook/config/logger";
import { NextResponse } from "next/server";

import { createHealthPayload } from "@/lib/health";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export function GET() {
  return NextResponse.json(createHealthPayload("web"), {
    headers: {
      "cache-control": "no-store",
      "x-request-id": createRequestId(),
    },
  });
}
