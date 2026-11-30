# PhotoBook AI service

FastAPI skeleton for the Smart creation pipeline (Phase 6). Phase 0 provides only
`/`, `/health` and `/docs` (non-production), plus request ids, structured JSON logs
and RFC 7807-style errors.

Run with `uv run uvicorn app.main:app --reload --port 8000` from this directory, or
let `pnpm dev` start it. Tests: `uv run pytest`. Lint: `uv run ruff check .`.
Typecheck: `uv run mypy app`.

Phase 6 adds pinned open_clip embeddings, clustering, layout solving and deterministic
fallbacks. Photos must never leave the infrastructure for embedding.
