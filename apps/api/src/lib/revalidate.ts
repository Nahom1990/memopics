import { env } from "../env";

/**
 * Best-effort revalidation of the Next.js storefront after a template
 * visibility or version change. Failures never roll back an admin action: the
 * 5-minute ISR fallback still picks the change up.
 */
export async function revalidateStorefront(paths: string[]): Promise<void> {
  const base = env.PUBLIC_WEB_URL;
  const secret = env.AUTH_SECRET;
  if (!base || !secret) return;
  try {
    const response = await fetch(`${base.replace(/\/$/, "")}/api/admin/revalidate`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-revalidate-secret": secret,
      },
      body: JSON.stringify({ paths: [...new Set(paths)].slice(0, 20) }),
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) {
      console.warn("Storefront revalidation failed", response.status);
    }
  } catch (error) {
    console.warn("Storefront revalidation request failed", error);
  }
}

export function templateRevalidationPaths(template: {
  id: string;
  slug: string;
  previousSlug?: string | null;
}): string[] {
  return [
    "/",
    "/templates",
    `/templates/${template.slug}`,
    ...(template.previousSlug && template.previousSlug !== template.slug
      ? [`/templates/${template.previousSlug}`]
      : []),
    "/admin/templates",
    `/admin/templates/${template.id}`,
  ];
}
