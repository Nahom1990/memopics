"use client";

import { Button, Card, Input } from "@photobook/ui";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { publicEnv } from "@/env.public";

function apiUrl(path: string): string {
  return `${publicEnv.NEXT_PUBLIC_API_URL.replace(/\/$/, "")}${path}`;
}

export function TwoFactorChallenge() {
  const router = useRouter();
  const [mode, setMode] = useState<"totp" | "recovery">("totp");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setError(null);
    try {
      const response = await fetch(apiUrl("/v1/auth/2fa/verify"), {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code, method: mode }),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { detail?: string } | null;
        throw new Error(body?.detail ?? "That code is not valid.");
      }
      router.replace("/admin");
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "That code is not valid.");
    } finally {
      setPending(false);
    }
  }

  return (
    <Card className="p-6">
      <h1 className="font-serif text-3xl font-semibold text-ink-950">Verify it’s you</h1>
      <p className="mt-2 text-sm leading-relaxed text-ink-700">
        Enter the current code from your authenticator app. A fresh verification is also required
        before sensitive team changes.
      </p>

      <div className="mt-4 flex gap-2" role="tablist" aria-label="Verification method">
        <Button
          type="button"
          role="tab"
          aria-selected={mode === "totp"}
          variant={mode === "totp" ? "primary" : "secondary"}
          size="sm"
          onClick={() => {
            setMode("totp");
            setCode("");
            setError(null);
          }}
        >
          Authenticator code
        </Button>
        <Button
          type="button"
          role="tab"
          aria-selected={mode === "recovery"}
          variant={mode === "recovery" ? "primary" : "secondary"}
          size="sm"
          onClick={() => {
            setMode("recovery");
            setCode("");
            setError(null);
          }}
        >
          Recovery code
        </Button>
      </div>

      <form onSubmit={submit} className="mt-5 space-y-3">
        <label className="block text-sm font-medium text-ink-900" htmlFor="challenge-code">
          {mode === "totp" ? "Six-digit code" : "One-time recovery code"}
          <Input
            id="challenge-code"
            name="code"
            inputMode={mode === "totp" ? "numeric" : "text"}
            autoComplete="one-time-code"
            required
            value={code}
            onChange={(event) => setCode(event.target.value)}
            className={mode === "totp" ? "mt-1 tracking-[0.3em]" : "mt-1 font-mono"}
          />
        </label>
        {error ? (
          <p
            role="alert"
            className="rounded-lg border border-danger/40 bg-danger/5 p-3 text-sm text-danger"
          >
            {error}
          </p>
        ) : null}
        <Button type="submit" disabled={pending}>
          {pending ? "Checking…" : "Verify"}
        </Button>
      </form>
    </Card>
  );
}
