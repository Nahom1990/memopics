"use client";

import { Button } from "@photobook/ui";
import { useRouter } from "next/navigation";
import { useTransition } from "react";

export function RetryButton({ label }: { label: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  return (
    <Button
      type="button"
      variant="secondary"
      onClick={() => startTransition(() => router.refresh())}
      disabled={pending}
    >
      {pending ? `${label}…` : label}
    </Button>
  );
}
