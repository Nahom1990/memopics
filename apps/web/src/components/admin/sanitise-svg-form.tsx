"use client";

import { Button } from "@photobook/ui";
import { useActionState } from "react";

export interface SanitiseSvgState {
  svg?: string;
  removed?: string[];
  error?: string;
}

export function SanitiseSvgForm({
  action,
}: {
  action: (state: SanitiseSvgState, formData: FormData) => Promise<SanitiseSvgState>;
}) {
  const [state, formAction, pending] = useActionState(action, {});
  return (
    <form action={formAction} className="mt-4 grid gap-3">
      <label className="text-sm font-medium text-ink-800">
        SVG source
        <textarea
          name="svg"
          rows={5}
          required
          placeholder='<svg xmlns="http://www.w3.org/2000/svg">…</svg>'
          className="mt-1 w-full rounded-md border border-line bg-white px-3 py-2 font-mono text-xs"
        />
      </label>
      <div>
        <Button type="submit" variant="secondary" disabled={pending}>
          {pending ? "Sanitising…" : "Sanitise SVG"}
        </Button>
      </div>
      {state.error ? (
        <p role="alert" className="text-sm text-danger">
          {state.error}
        </p>
      ) : null}
      {state.svg ? (
        <div>
          <p role="status" className="text-sm font-medium text-success">
            SVG sanitised.
            {state.removed && state.removed.length > 0
              ? ` Removed: ${state.removed.join(", ")}.`
              : " No unsafe content was found."}
          </p>
          <label className="mt-2 block text-sm font-medium text-ink-800">
            Sanitised SVG
            <textarea
              readOnly
              rows={6}
              value={state.svg}
              className="mt-1 w-full rounded-md border border-line bg-surface-muted px-3 py-2 font-mono text-xs"
            />
          </label>
          <p className="mt-1 text-xs text-ink-500">
            Host this output on your licensed CDN, then register its public URL below. SVG uploads
            are never served directly from the admin app.
          </p>
        </div>
      ) : null}
    </form>
  );
}
