"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { adminApi } from "@/lib/admin-api";

function value(formData: FormData, key: string): string {
  return String(formData.get(key) ?? "").trim();
}

function failurePath(message: string): string {
  return `/admin/users?error=${encodeURIComponent(message)}`;
}

export async function inviteUserAction(formData: FormData): Promise<void> {
  const email = value(formData, "email");
  const role = value(formData, "role");
  const result = await adminApi("/v1/admin/invitations", {
    method: "POST",
    body: { email, role },
  });
  if (!result.ok) {
    redirect(failurePath(result.detail ?? "The invitation could not be sent."));
  }
  revalidatePath("/admin/users");
  redirect(`/admin/users?invited=${encodeURIComponent(email)}`);
}

export async function updateRoleAction(formData: FormData): Promise<void> {
  const id = value(formData, "id");
  const role = value(formData, "role");
  const result = await adminApi(`/v1/admin/users/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: { role },
  });
  if (!result.ok) redirect(failurePath(result.detail ?? "The role could not be changed."));
  revalidatePath("/admin/users");
  redirect("/admin/users?updated=role");
}

export async function toggleDisabledAction(formData: FormData): Promise<void> {
  const id = value(formData, "id");
  const disabled = value(formData, "disabled") === "true";
  const result = await adminApi(`/v1/admin/users/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: { disabled },
  });
  if (!result.ok) redirect(failurePath(result.detail ?? "The account could not be updated."));
  revalidatePath("/admin/users");
  redirect("/admin/users?updated=status");
}

export async function resetTwoFactorAction(formData: FormData): Promise<void> {
  const id = value(formData, "id");
  const result = await adminApi(`/v1/admin/users/${encodeURIComponent(id)}/reset-2fa`, {
    method: "POST",
  });
  if (!result.ok) redirect(failurePath(result.detail ?? "Two-factor could not be reset."));
  revalidatePath("/admin/users");
  redirect("/admin/users?updated=2fa");
}
