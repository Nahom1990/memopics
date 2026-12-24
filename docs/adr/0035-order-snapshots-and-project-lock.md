# ADR 0035: Immutable order snapshots and project lock

- **Status:** Accepted for Phase 8 Stage B
- **Decision:** Creating an order runs inside one PostgreSQL transaction: lock the project row, check ownership and not-already-ordered, verify the saved document revision, re-run pre-flight on the saved document, recompute the quote from selections against the active price list, compare the customer-confirmed total (409 on change), create the order and immutable snapshot rows, first status event, audit row, and set `projects.order_lock_id`. The snapshot stores the document, product configuration, production/size assumptions, photo references, quote lines and acknowledged warnings. A DB trigger rejects updates/deletes on `order_snapshots`.
- **Locking:** `projects.order_lock_id` records the active order; project-modifying API paths call `assertProjectEditable`/`assertLoadedProjectEditable` and return 423 with `project_ordered`. Cancelling an order clears the lock. Completed orders stay locked. Customers duplicate an ordered project to make changes.
- **Retention:** Ordered projects are not purged by retention cleanup until the latest order is completed or cancelled and the configured retention days have passed.
- **Trade-off:** Duplicate copies photo metadata/derivatives sharing object keys; originals use a copied key name. Full storage byte copy is not part of Stage B.
