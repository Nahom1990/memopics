DROP INDEX IF EXISTS projects_order_lock_id_idx;
ALTER TABLE projects DROP COLUMN IF EXISTS order_lock_id;

DROP TABLE IF EXISTS order_payment_reports;
DROP TRIGGER IF EXISTS order_payments_no_delete ON order_payments;
DROP TABLE IF EXISTS order_payments;
DROP TABLE IF EXISTS order_status_events;
DROP TRIGGER IF EXISTS order_snapshots_immutable ON order_snapshots;
DROP TABLE IF EXISTS order_snapshots;
DROP FUNCTION IF EXISTS luma_order_snapshot_immutable();
DROP TABLE IF EXISTS orders;
