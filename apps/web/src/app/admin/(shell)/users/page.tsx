import { Button, Card, Input } from "@photobook/ui";
import Link from "next/link";

import { AdminNotice, AdminPageHeader } from "@/components/admin/admin-ui";
import { adminApi } from "@/lib/admin-api";
import { requireAdminShell } from "@/lib/admin-session";

import {
  inviteUserAction,
  resetTwoFactorAction,
  toggleDisabledAction,
  updateRoleAction,
} from "./actions";

interface AdminUser {
  id: string;
  email: string;
  name: string | null;
  role: "customer" | "designer" | "admin";
  twoFactorEnabled: boolean;
  disabledAt: string | null;
  lastSignInAt: string | null;
  createdAt: string;
}

interface UsersResponse {
  items: AdminUser[];
  nextCursor: string | null;
}

interface InvitationsResponse {
  items: Array<{
    id: string;
    email: string;
    role: "customer" | "designer" | "admin";
    expiresAt: string;
    acceptedAt: string | null;
    revokedAt: string | null;
    createdAt: string;
  }>;
}

function formatDate(value: string | null): string {
  if (!value) return "Never";
  return new Intl.DateTimeFormat("en-ET", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

export default async function AdminUsersPage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string;
    role?: string;
    status?: string;
    cursor?: string;
    error?: string;
    invited?: string;
    updated?: string;
  }>;
}) {
  await requireAdminShell();
  const params = await searchParams;
  const query = new URLSearchParams();
  if (params.q) query.set("q", params.q);
  if (params.role) query.set("role", params.role);
  if (params.status) query.set("status", params.status);
  if (params.cursor) query.set("cursor", params.cursor);
  query.set("limit", "50");

  const [usersResult, invitationsResult] = await Promise.all([
    adminApi<UsersResponse>(`/v1/admin/users?${query.toString()}`),
    adminApi<InvitationsResponse>("/v1/admin/invitations"),
  ]);

  const nextQuery = new URLSearchParams(query);
  if (usersResult.data?.nextCursor) nextQuery.set("cursor", usersResult.data.nextCursor);

  return (
    <div className="space-y-8">
      <AdminPageHeader
        eyebrow="Team"
        title="Users and access"
        description="Invite designers or admins, change roles and disable accounts. The last active admin cannot be removed."
      />

      {params.error ? <AdminNotice tone="error">{params.error}</AdminNotice> : null}
      {params.invited ? (
        <AdminNotice tone="success">Invitation sent to {params.invited}.</AdminNotice>
      ) : null}
      {params.updated ? (
        <AdminNotice tone="success">
          The user record was updated and the change is audited.
        </AdminNotice>
      ) : null}

      <Card className="p-5">
        <h2 className="font-serif text-xl font-semibold text-ink-950">Invite a team member</h2>
        <p className="mt-1 text-sm text-ink-600">
          The invitation link expires after 72 hours. The recipient must sign in with the invited
          email and enrol an authenticator before using admin pages.
        </p>
        <form action={inviteUserAction} className="mt-4 grid gap-3 sm:grid-cols-[1fr_12rem_auto]">
          <label className="block text-sm font-medium text-ink-900" htmlFor="invite-email">
            <span className="mb-1 block">Email</span>
            <Input id="invite-email" name="email" type="email" required autoComplete="email" />
          </label>
          <label className="block text-sm font-medium text-ink-900">
            <span className="mb-1 block">Role</span>
            <select
              name="role"
              defaultValue="designer"
              className="flex h-11 w-full rounded-md border border-line bg-surface-raised px-3 text-sm text-ink-950"
            >
              <option value="designer">Designer</option>
              <option value="admin">Admin</option>
            </select>
          </label>
          <div className="flex items-end">
            <Button type="submit">Send invitation</Button>
          </div>
        </form>
      </Card>

      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-end justify-between gap-3 border-b border-line p-5">
          <div>
            <h2 className="font-serif text-xl font-semibold text-ink-950">Accounts</h2>
            <p className="mt-1 text-sm text-ink-600">
              {usersResult.data?.items.length ?? 0} shown on this page
            </p>
          </div>
          <form method="get" className="flex flex-wrap items-end gap-2">
            <label className="text-xs font-medium text-ink-700" htmlFor="user-search">
              <span className="mb-1 block">Search</span>
              <Input
                id="user-search"
                name="q"
                defaultValue={params.q ?? ""}
                placeholder="Email or name"
                className="h-9"
              />
            </label>
            <label className="text-xs font-medium text-ink-700">
              <span className="mb-1 block">Role</span>
              <select
                name="role"
                defaultValue={params.role ?? ""}
                className="h-9 rounded-md border border-line bg-surface-raised px-2 text-sm"
              >
                <option value="">Any</option>
                <option value="customer">Customer</option>
                <option value="designer">Designer</option>
                <option value="admin">Admin</option>
              </select>
            </label>
            <label className="text-xs font-medium text-ink-700">
              <span className="mb-1 block">Status</span>
              <select
                name="status"
                defaultValue={params.status ?? ""}
                className="h-9 rounded-md border border-line bg-surface-raised px-2 text-sm"
              >
                <option value="">Any</option>
                <option value="active">Active</option>
                <option value="disabled">Disabled</option>
              </select>
            </label>
            <Button type="submit" variant="secondary" size="sm">
              Filter
            </Button>
          </form>
        </div>

        {!usersResult.ok || !usersResult.data ? (
          <div className="p-5">
            <AdminNotice tone="error">{usersResult.detail}</AdminNotice>
          </div>
        ) : (
          // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- scrollable tables must be keyboard scrollable
          <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Users table">
            <table className="w-full min-w-[56rem] border-collapse text-left text-sm">
              <caption className="sr-only">
                Admin user accounts with role and security state
              </caption>
              <thead className="bg-surface-warm text-xs uppercase tracking-[0.1em] text-ink-600">
                <tr>
                  <th scope="col" className="px-5 py-3 font-semibold">
                    User
                  </th>
                  <th scope="col" className="px-3 py-3 font-semibold">
                    Role
                  </th>
                  <th scope="col" className="px-3 py-3 font-semibold">
                    2FA
                  </th>
                  <th scope="col" className="px-3 py-3 font-semibold">
                    Last sign-in
                  </th>
                  <th scope="col" className="px-3 py-3 font-semibold">
                    Status
                  </th>
                  <th scope="col" className="px-5 py-3 text-right font-semibold">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {usersResult.data.items.map((user) => (
                  <tr key={user.id} className="align-top">
                    <td className="px-5 py-4">
                      <p className="font-medium text-ink-950">{user.name ?? "No name"}</p>
                      <p className="text-xs text-ink-600">{user.email}</p>
                    </td>
                    <td className="px-3 py-4">
                      <form action={updateRoleAction} className="flex items-center gap-2">
                        <input type="hidden" name="id" value={user.id} />
                        <label className="sr-only" htmlFor={`role-${user.id}`}>
                          Role for {user.email}
                        </label>
                        <select
                          id={`role-${user.id}`}
                          name="role"
                          defaultValue={user.role}
                          className="h-9 rounded-md border border-line bg-surface-raised px-2 text-sm capitalize"
                        >
                          <option value="customer">Customer</option>
                          <option value="designer">Designer</option>
                          <option value="admin">Admin</option>
                        </select>
                        <Button type="submit" variant="ghost" size="sm">
                          Save
                        </Button>
                      </form>
                    </td>
                    <td className="px-3 py-4">
                      <span className="inline-flex rounded-full border border-line px-2 py-0.5 text-xs">
                        {user.twoFactorEnabled ? "Enabled" : "Not enrolled"}
                      </span>
                    </td>
                    <td className="px-3 py-4 text-xs text-ink-600">
                      {formatDate(user.lastSignInAt)}
                    </td>
                    <td className="px-3 py-4">
                      <span className="inline-flex rounded-full border border-line px-2 py-0.5 text-xs">
                        {user.disabledAt ? "Disabled" : "Active"}
                      </span>
                    </td>
                    <td className="px-5 py-4">
                      <div className="flex flex-wrap justify-end gap-2">
                        <form action={toggleDisabledAction}>
                          <input type="hidden" name="id" value={user.id} />
                          <input
                            type="hidden"
                            name="disabled"
                            value={user.disabledAt ? "false" : "true"}
                          />
                          <Button type="submit" variant="secondary" size="sm">
                            {user.disabledAt ? "Enable" : "Disable"}
                          </Button>
                        </form>
                        <form action={resetTwoFactorAction}>
                          <input type="hidden" name="id" value={user.id} />
                          <Button type="submit" variant="secondary" size="sm">
                            Reset 2FA
                          </Button>
                        </form>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {usersResult.data?.nextCursor ? (
          <div className="border-t border-line p-4 text-right">
            <Link
              href={`/admin/users?${nextQuery.toString()}`}
              className="text-sm font-medium underline underline-offset-4"
            >
              Next page
            </Link>
          </div>
        ) : null}
      </Card>

      <Card className="p-5">
        <h2 className="font-serif text-xl font-semibold text-ink-950">Recent invitations</h2>
        {!invitationsResult.ok || !invitationsResult.data ? (
          <p className="mt-3 text-sm text-danger">{invitationsResult.detail}</p>
        ) : invitationsResult.data.items.length === 0 ? (
          <p className="mt-3 text-sm text-ink-600">No invitations sent yet.</p>
        ) : (
          <ul className="mt-4 divide-y divide-line">
            {invitationsResult.data.items.map((invitation) => (
              <li
                key={invitation.id}
                className="flex flex-wrap items-center justify-between gap-2 py-3"
              >
                <div>
                  <p className="text-sm font-medium text-ink-950">{invitation.email}</p>
                  <p className="text-xs capitalize text-ink-600">{invitation.role}</p>
                </div>
                <p className="text-xs text-ink-600">
                  {invitation.acceptedAt
                    ? `Accepted ${formatDate(invitation.acceptedAt)}`
                    : invitation.revokedAt
                      ? "Replaced by a newer invitation"
                      : `Expires ${formatDate(invitation.expiresAt)}`}
                </p>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
