import { redirect } from "next/navigation";

import { TwoFactorEnrol } from "@/components/admin/two-factor-enrol";
import { requireStaffSession } from "@/lib/admin-session";

export const metadata = {
  title: "Set up two-factor authentication",
  robots: { index: false, follow: false, nocache: true },
};

export default async function TwoFactorSetupPage() {
  const session = await requireStaffSession();
  if (session.twoFactorEnabled) {
    redirect(session.twoFactorVerifiedAt ? "/admin" : "/admin/2fa");
  }

  return (
    <div className="mx-auto flex min-h-dvh max-w-3xl flex-col justify-center px-4 py-10">
      <TwoFactorEnrol />
      <p className="mt-4 text-xs leading-relaxed text-ink-500">
        TOTP secrets are encrypted with the deployment auth key. Recovery codes are stored as keyed
        hashes. If you lose both, another admin can reset your 2FA from the Users screen and the
        reset is audited.
      </p>
    </div>
  );
}
