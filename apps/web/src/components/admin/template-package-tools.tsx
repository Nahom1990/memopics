"use client";

import { Button, Card } from "@photobook/ui";
import Link from "next/link";
import { useRef, useState } from "react";

import {
  importTemplatePackageFile,
  previewTemplatePackage,
  type TemplatePackagePreview,
} from "@/lib/admin-template-api";

type ConflictPolicy = "rename" | "skip" | "fail";

export function TemplatePackageTools() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [policy, setPolicy] = useState<ConflictPolicy>("rename");
  const [preview, setPreview] = useState<TemplatePackagePreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  function choose(next: File | null) {
    setFile(next);
    setPreview(null);
    setError(null);
    setMessage(null);
  }

  async function runPreview() {
    if (!file) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const result = await previewTemplatePackage(file, policy);
      setPreview(result);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not validate the package.");
    } finally {
      setBusy(false);
    }
  }

  async function runImport() {
    if (!file || !preview) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const result = await importTemplatePackageFile(file, policy);
      setPreview(result);
      setMessage(
        `Imported ${result.createdTemplateIds.length} template${result.createdTemplateIds.length === 1 ? "" : "s"} as drafts.`,
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not import the package.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-serif text-xl font-semibold text-ink-950">Export and import</h2>
          <p className="mt-1 max-w-2xl text-sm text-ink-600">
            Export produces a zip with template JSON, theme, referenced assets, licence metadata and
            a checksummed manifest. Import validates the manifest, schema and licences, previews the
            records it will create, and only ever creates drafts.
          </p>
        </div>
        <a
          href="/admin/templates/export?scope=published"
          className="inline-flex min-h-11 items-center rounded-md border border-line px-4 text-sm font-medium text-ink-900 hover:bg-surface-muted"
        >
          Export all published
        </a>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="space-y-3">
          <label className="block text-sm font-medium text-ink-800">
            Package zip
            <input
              ref={inputRef}
              type="file"
              accept=".zip,application/zip"
              onChange={(event) => choose(event.target.files?.[0] ?? null)}
              className="mt-1 block w-full rounded-md border border-line bg-white px-3 py-2 text-sm file:mr-3 file:rounded file:border-0 file:bg-surface-muted file:px-3 file:py-2 file:text-sm file:font-medium"
            />
          </label>
          <label className="block text-sm font-medium text-ink-800">
            Slug conflicts
            <select
              value={policy}
              onChange={(event) => setPolicy(event.target.value as ConflictPolicy)}
              className="mt-1 min-h-11 w-full rounded-md border border-line bg-white px-3 text-sm"
            >
              <option value="rename">Rename imported slugs</option>
              <option value="skip">Skip conflicting templates</option>
              <option value="fail">Fail the whole import</option>
            </select>
          </label>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => void runPreview()}
              disabled={!file || busy}
            >
              {busy ? "Checking…" : "Validate and preview"}
            </Button>
            <Button type="button" onClick={() => void runImport()} disabled={!preview || busy}>
              Import as drafts
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                choose(null);
                if (inputRef.current) inputRef.current.value = "";
              }}
              disabled={!file}
            >
              Clear
            </Button>
          </div>
        </div>

        <aside className="rounded-lg border border-line bg-surface-muted p-3 text-xs text-ink-700">
          <p className="font-semibold text-ink-900">Import rules</p>
          <ul className="mt-2 list-disc space-y-1 pl-4">
            <li>Only draft templates are created; nothing is published.</li>
            <li>Published templates are never overwritten silently.</li>
            <li>Assets with matching checksums are reused.</li>
            <li>Missing asset files are reported before import.</li>
          </ul>
        </aside>
      </div>

      {error ? (
        <p
          role="alert"
          className="mt-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900"
        >
          {error}
        </p>
      ) : null}
      {message ? (
        <p
          role="status"
          className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900"
        >
          {message}
        </p>
      ) : null}

      {preview ? (
        <div className="mt-4 space-y-3 rounded-lg border border-line p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-ink-950">
              {preview.dryRun ? "Preview" : "Imported"}
            </h3>
            <span className="text-xs text-ink-600">
              {preview.assets.created} assets created · {preview.assets.reused} reused ·{" "}
              {preview.assets.missingFiles} missing files
            </span>
          </div>
          {preview.warnings.length > 0 ? (
            <ul className="text-amber-900 list-disc space-y-1 pl-4 text-xs">
              {preview.warnings.map((warning) => (
                <li key={warning}>{warning}</li>
              ))}
            </ul>
          ) : null}
          <div className="overflow-x-auto">
            <table className="min-w-full text-left text-sm">
              <caption className="sr-only">Template package preview</caption>
              <thead className="border-b border-line text-xs uppercase tracking-[0.08em] text-ink-600">
                <tr>
                  <th scope="col" className="px-3 py-2">
                    Template
                  </th>
                  <th scope="col" className="px-3 py-2">
                    Action
                  </th>
                  <th scope="col" className="px-3 py-2">
                    Slug
                  </th>
                  <th scope="col" className="px-3 py-2">
                    Assets
                  </th>
                </tr>
              </thead>
              <tbody>
                {preview.templates.map((entry) => (
                  <tr key={entry.sourceId} className="border-b border-line last:border-0">
                    <td className="px-3 py-2 font-medium text-ink-900">{entry.name}</td>
                    <td className="px-3 py-2 text-ink-700">{entry.action}</td>
                    <td className="px-3 py-2 font-mono text-xs text-ink-700">{entry.nextSlug}</td>
                    <td className="px-3 py-2 text-ink-700">{entry.assetCount}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {preview.createdTemplateIds.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              {preview.createdTemplateIds.map((id) => (
                <Link
                  key={id}
                  href={`/admin/templates/${id}`}
                  className="text-sm font-medium text-brand-700 underline-offset-2 hover:underline"
                >
                  Open imported draft
                </Link>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </Card>
  );
}
