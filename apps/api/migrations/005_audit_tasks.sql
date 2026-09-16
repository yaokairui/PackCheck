ALTER TABLE audit_batches
  ADD COLUMN IF NOT EXISTS audit_mode TEXT CHECK (audit_mode IN ('document', 'comparison')),
  ADD COLUMN IF NOT EXISTS product_name TEXT,
  ADD COLUMN IF NOT EXISTS customer_name TEXT,
  ADD COLUMN IF NOT EXISTS sales_channel TEXT NOT NULL DEFAULT 'unspecified' CHECK (sales_channel IN ('online', 'offline', 'unspecified')),
  ADD COLUMN IF NOT EXISTS result JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS review_status TEXT CHECK (review_status IN ('passed', 'needs_review', 'blocked')),
  ADD COLUMN IF NOT EXISTS error_message TEXT;

ALTER TABLE audit_items
  ADD COLUMN IF NOT EXISTS input_role TEXT CHECK (input_role IN ('reference', 'package')),
  ADD COLUMN IF NOT EXISTS extraction JSONB;
