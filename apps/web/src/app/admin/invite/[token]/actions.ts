"use server";

import { redirect } from "next/navigation";

import { adminApi } from "@/lib/admin-api";

export async function acceptInvitationAction(formData: FormData): Promise<void> {
  const token = String(formData.get("token") ?? "");
  const result = await adminApi<{ role: "designer" | "admin" }>("/v1/admin/invitations/accept", {
    method: "POST",
    body: { token },
  });
  if (!result.ok) {
    redirect(
      `/admin/invite/${encodeURIComponent(token)}?error=${encodeURIComponent(
        result.detail ?? "The invitation could not be accepted.",
      )}`,
    );
  }
  redirect("/admin");
}
