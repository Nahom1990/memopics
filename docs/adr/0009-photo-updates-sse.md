# 0009 — Server-sent events for photo progress

- **Status:** Accepted
- **Date:** 2026-12-04
- **Deciders:** Platform engineering
- **Related:** ADR 0008, `spec.md` §6, `plan.md` Phase 3

## Context

The upload screen needs to reflect worker state changes (`processing`, `ready`,
`warning`, `failed`) without making the customer reload the page or poll every
photo individually. The direction is one-way: the server reports state, the
browser does not send commands over the live channel. The project is a single
API process in development and may scale horizontally later.

## Decision

- Expose `GET /v1/projects/:id/events` as an authenticated
  `text/event-stream` response.
- Resolve the user or guest session and authorize the project before
  hijacking the response.
- Send a snapshot immediately on connect, then re-query the project's photos
  every two seconds in the API process and emit an event only when the
  serialized photo snapshot changes. Send a comment keep-alive when unchanged.
- Use `EventSource` in the browser with automatic reconnect. The client also
  runs a polling fallback when the stream errors, and shows a non-blocking
  “live updates paused” notice.
- Do not introduce cross-process pub/sub in Phase 3. The database is the shared
  source of truth, so a multi-instance API remains correct, at the cost of one
  small query per open project every two seconds.
- Do not use WebSockets. There are no client-to-server events on this screen,
  and WebSockets would add connection management, authentication and scaling
  work without improving the customer flow.

## Consequences

- The live channel works through normal HTTP auth cookies and existing CORS
  rules, and survives proxies that buffer only if keep-alive/buffering hints
  are respected.
- At larger scale the two-second DB polling should be replaced by a Valkey
  pub/sub fan-out or a dedicated notification service; the event contract can
  stay unchanged.
- A disconnected browser still converges through the polling fallback and a
  full project refresh on reload.
