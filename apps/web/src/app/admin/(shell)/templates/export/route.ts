import { cookies } from "next/headers";

import { serverEnv, publicEnv } from "@/env";
import { requireStaffShell } from "@/lib/admin-session";

function apiBase(): string {
  return (serverEnv.API_INTERNAL_URL ?? publicEnv.NEXT_PUBLIC_API_URL).replace(/\/$/, "");
}

export async function GET(request: Request) {
  await requireStaffShell();
  const incoming = new URL(request.url);
  const target = new URL(`${apiBase()}/v1/admin/templates/export`);
  const scope = incoming.searchParams.get("scope");
  if (scope === "published") {
    target.searchParams.set("scope", "published");
  } else {
    const id = incoming.searchParams.get("templateId");
    if (!id) {
      return new Response("Choose a template or export published templates.", { status: 400 });
    }
    target.searchParams.set("templateId", id);
    target.searchParams.set("scope", "template");
  }

  const cookieStore = await cookies();
  const response = await fetch(target, {
    headers: {
      cookie: cookieStore.toString(),
      origin: new URL(serverEnv.AUTH_URL).origin,
    },
    cache: "no-store",
  });
  if (!response.ok) {
    return new Response(await response.text(), {
      status: response.status,
      headers: { "content-type": response.headers.get("content-type") ?? "text/plain" },
    });
  }
  const headers = new Headers();
  const contentType = response.headers.get("content-type");
  const disposition = response.headers.get("content-disposition");
  if (contentType) headers.set("content-type", contentType);
  if (disposition) headers.set("content-disposition", disposition);
  headers.set("cache-control", "no-store");
  return new Response(response.body, { status: 200, headers });
}
