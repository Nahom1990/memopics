"use client";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: "100dvh",
          display: "grid",
          placeItems: "center",
          background: "#fffdfb",
          color: "#1c1917",
          fontFamily: "ui-sans-serif, system-ui, sans-serif",
          padding: "1.5rem",
        }}
      >
        <main style={{ maxWidth: "34rem" }}>
          <p style={{ color: "#943d22", fontSize: "0.875rem", letterSpacing: "0.18em" }}>
            SOMETHING WENT WRONG
          </p>
          <h1 style={{ fontFamily: "Georgia, serif", fontSize: "2rem", margin: "0.5rem 0" }}>
            We lost the thread.
          </h1>
          <p style={{ color: "#514b47", lineHeight: 1.6 }}>
            The page could not be loaded. Your saved work is safe. Try again, or come back in a
            moment.
          </p>
          <button
            type="button"
            onClick={reset}
            style={{
              marginTop: "1rem",
              minHeight: "2.75rem",
              padding: "0 1rem",
              borderRadius: "0.625rem",
              border: "0",
              background: "#943d22",
              color: "#fffdfb",
              fontSize: "0.875rem",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            Try again
          </button>
          {error.digest ? (
            <p style={{ marginTop: "1rem", color: "#78716c", fontSize: "0.75rem" }}>
              Reference: {error.digest}
            </p>
          ) : null}
        </main>
      </body>
    </html>
  );
}
