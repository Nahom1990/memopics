"use client";

import { Button, Card, Input } from "@photobook/ui";
import QRCode from "qrcode";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { publicEnv } from "@/env.public";

function apiUrl(path: string): string {
  return `${publicEnv.NEXT_PUBLIC_API_URL.replace(/\/$/, "")}${path}`;
}

async function problemMessage(response: Response): Promise<string> {
  const body = (await response.json().catch(() => null)) as { detail?: string } | null;
  return body?.detail ?? "Something went wrong. Try again.";
}

export function TwoFactorEnrol() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [otpauthUrl, setOtpauthUrl] = useState<string | null>(null);
  const [account, setAccount] = useState<string>("");
  const [issuer, setIssuer] = useState("Luma");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch(apiUrl("/v1/auth/2fa/enrol"), {
      method: "POST",
      credentials: "include",
      cache: "no-store",
    })
      .then(async (response) => {
        if (!response.ok) throw new Error(await problemMessage(response));
        return (await response.json()) as {
          secret: string;
          otpauthUrl: string;
          account: string;
          issuer: string;
        };
      })
      .then((data) => {
        if (cancelled) return;
        setSecret(data.secret);
        setOtpauthUrl(data.otpauthUrl);
        setAccount(data.account);
        setIssuer(data.issuer);
      })
      .catch((cause: unknown) => {
        if (!cancelled) {
          setError(cause instanceof Error ? cause.message : "Could not start enrolment.");
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!otpauthUrl || !canvasRef.current) return;
    void QRCode.toCanvas(canvasRef.current, otpauthUrl, {
      width: 220,
      margin: 1,
      color: { dark: "#1f1b18", light: "#ffffff" },
    }).catch(() => setError("The QR code could not be rendered. Use the manual key."));
  }, [otpauthUrl]);

  async function verify(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setError(null);
    try {
      const response = await fetch(apiUrl("/v1/auth/2fa/enrol/verify"), {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code }),
      });
      if (!response.ok) throw new Error(await problemMessage(response));
      const data = (await response.json()) as { recoveryCodes: string[] };
      setRecoveryCodes(data.recoveryCodes);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "That code is not valid.");
    } finally {
      setPending(false);
    }
  }

  if (recoveryCodes) {
    return (
      <Card className="p-6">
        <h1 className="font-serif text-3xl font-semibold text-ink-950">Save your recovery codes</h1>
        <p className="mt-2 text-sm leading-relaxed text-ink-700">
          Each code works once if you lose your authenticator. Store them offline. They will not be
          shown again.
        </p>
        <ul className="mt-5 grid gap-2 rounded-lg border border-line bg-surface-warm p-4 font-mono text-sm sm:grid-cols-2">
          {recoveryCodes.map((recoveryCode) => (
            <li key={recoveryCode}>{recoveryCode}</li>
          ))}
        </ul>
        <div className="mt-5 flex flex-wrap gap-3">
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              void navigator.clipboard?.writeText(recoveryCodes.join("\n"));
            }}
          >
            Copy all codes
          </Button>
          <Link
            href="/admin"
            className="inline-flex min-h-11 items-center rounded-md bg-brand-700 px-4 text-sm font-medium text-white hover:bg-brand-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
          >
            Continue to admin
          </Link>
        </div>
      </Card>
    );
  }

  return (
    <Card className="p-6">
      <h1 className="font-serif text-3xl font-semibold text-ink-950">
        Set up two-factor authentication
      </h1>
      <p className="mt-2 text-sm leading-relaxed text-ink-700">
        Admin and designer accounts need an authenticator app. Scan the QR code, then enter the
        six-digit code. This page works before the admin shell unlocks.
      </p>

      {error ? (
        <p
          role="alert"
          className="mt-4 rounded-lg border border-danger/40 bg-danger/5 p-3 text-sm text-danger"
        >
          {error}
        </p>
      ) : null}

      <div className="mt-6 grid gap-6 sm:grid-cols-[240px_1fr]">
        <div>
          <canvas ref={canvasRef} className="rounded-lg border border-line bg-white p-2" />
          <p className="mt-2 text-xs text-ink-600">
            {issuer} · {account || "your account"}
          </p>
        </div>
        <div className="space-y-5">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.12em] text-ink-500">
              Manual key
            </p>
            <code className="mt-1 block break-all rounded-md border border-line bg-surface-warm px-3 py-2 font-mono text-sm text-ink-950">
              {secret ?? "Preparing…"}
            </code>
            {secret ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="mt-2"
                onClick={() => {
                  void navigator.clipboard?.writeText(secret);
                }}
              >
                Copy key
              </Button>
            ) : null}
          </div>

          <form onSubmit={verify} className="space-y-3">
            <label className="block text-sm font-medium text-ink-900" htmlFor="enrol-code">
              Six-digit code
              <Input
                id="enrol-code"
                name="code"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9 ]{6,8}"
                required
                value={code}
                onChange={(event) => setCode(event.target.value)}
                className="mt-1 tracking-[0.3em]"
              />
            </label>
            <Button type="submit" disabled={pending || !secret}>
              {pending ? "Verifying…" : "Verify and enable"}
            </Button>
          </form>
        </div>
      </div>
    </Card>
  );
}
