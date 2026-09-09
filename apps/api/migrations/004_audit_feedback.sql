CREATE TABLE IF NOT EXISTS audit_feedback (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  audit_id UUID NOT NULL UNIQUE REFERENCES audit_items (id) ON DELETE CASCADE,
  is_correct BOOLEAN NOT NULL,
  error_type TEXT CHECK (error_type IN ('missed_detection', 'false_positive', 'suggestion_quality', 'other')),
  comment TEXT NOT NULL DEFAULT '' CHECK (length(comment) <= 2000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK ((is_correct AND error_type IS NULL) OR (NOT is_correct AND error_type IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS audit_feedback_audit_id_idx ON audit_feedback (audit_id);
