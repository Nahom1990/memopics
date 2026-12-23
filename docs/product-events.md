# Product events

Luma records a small, first-party product-event log to answer layout and
pre-flight usability questions. It is not an analytics pipeline: there is no
third-party forwarding, no advertising identifier, no cookie value, no free-form
metadata and no photo content.

## Schema

Table `product_events`:

| Column       | Type        | Notes                            |
| ------------ | ----------- | -------------------------------- |
| `id`         | uuid        | Primary key                      |
| `project_id` | uuid        | FK to `projects`, cascade delete |
| `name`       | text        | Allow-listed event name          |
| `properties` | jsonb       | Strict allow-listed keys only    |
| `created_at` | timestamptz | Default `now()`                  |

Allow-listed names and properties:

| Event                | When                                     | Properties                                |
| -------------------- | ---------------------------------------- | ----------------------------------------- |
| `layout_rating`      | User answers “Are these layouts useful?” | `rating: useful \| not_useful`            |
| `preview_opened`     | Full-screen preview opens                | `pageCount`                               |
| `preflight_shown`    | Pre-flight results are shown             | `pageCount`                               |
| `preflight_fixed`    | A later check has fewer issues           | `fixed: boolean`                          |
| `adjustment_used`    | Preset/auto/custom adjustment committed  | `presetId`, `scope: photo \| page \| all` |
| `share_link_created` | A read-only share link is created        | none                                      |
| `size_changed`       | A book size change is saved server-side  | see server payload below                  |

`size_changed` is written by the size-change service when it persists a new
revision (never trusted from the browser's free-form client payload). Its
properties record the source/target sizes and labels, mapping `mode`
(`template-variant` or `geometric`), adaptation `tier`, mapped
template/customer element counts, flagged page count/keys, new `revision`, and
an `adaptation` summary (`status`, `tier`, `quality`, `issueCount`, issues).
The generic `POST /events` allow-list accepts the same scalar size fields
(`fromSize`, `toSize`, `mode`, `tier`, `flaggedPages`, `revision`) only for
client-emitted events; project activity stores the same payload as a
`size_changed` activity entry with the actor when present.

Unknown names or extra property keys are rejected with `400`. The client sends
events fire-and-forget and never blocks an edit.

## Routes

- `POST /v1/projects/:id/events` — authorises project access, inserts one event.
- `DELETE /v1/projects/:id/events` — deletes all events for a project. The
  editor exposes this as **Delete usage history** in Settings.

## Retention

`EVENT_RETENTION_DAYS` (default 365, bounded 1–3650) controls the cleanup
window. `pruneProductEvents()` and `deleteProjectEvents()` live in
`apps/api/src/lib/events.ts`; a scheduled retention job is deferred to the
Phase 10 operations work. Deletion is immediate and does not affect the
document, photos or order data.

## Privacy

Properties deliberately exclude names, email addresses, IP addresses, photo
IDs, filenames, GPS, face data and free text. The API stores no request IP with
an event. A project's usage history can be removed from the editor without
deleting the book.
