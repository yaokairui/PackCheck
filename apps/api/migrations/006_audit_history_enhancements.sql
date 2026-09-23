ALTER TABLE audit_batches
  ADD COLUMN IF NOT EXISTS display_product_name TEXT,
  ADD COLUMN IF NOT EXISTS phase TEXT NOT NULL DEFAULT 'created';

ALTER TABLE audit_items ADD COLUMN IF NOT EXISTS thumbnail_storage_key TEXT;
CREATE INDEX IF NOT EXISTS audit_batches_display_product_name_idx
  ON audit_batches (organization_id, display_product_name);
