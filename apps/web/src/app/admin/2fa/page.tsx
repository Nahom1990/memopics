import { redirect } from "next/navigation";

import { TwoFactorChallenge } from "@/components/admin/two-factor-challenge";
import { requireStaffSession } from "@/lib/admin-session";

export const metadata = {
  title: "Verify two-factor authentication",
  robots: { index: false, follow: false, nocache: true },
};

export default async function TwoFactorChallengePage() {
  const session = await requireStaffSession();
  if (!session.twoFactorEnabled) redirect("/admin/2fa/setup");
  if (session.twoFactorVerifiedAt) redirect("/admin");

  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-4 py-10">
      <TwoFactorChallenge />
    </div>
  );
}
