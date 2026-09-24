CREATE TABLE IF NOT EXISTS invite_codes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  label TEXT,
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('admin', 'member')),
  created_by UUID REFERENCES users (id) ON DELETE SET NULL,
  used_by UUID REFERENCES users (id) ON DELETE SET NULL,
  used_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS invite_codes_open_idx
  ON invite_codes (created_at DESC)
  WHERE used_at IS NULL AND revoked_at IS NULL;

UPDATE memberships SET role = 'admin'
 WHERE organization_id = '00000000-0000-0000-0000-000000000001'
   AND user_id = '00000000-0000-0000-0000-000000000002'
   AND role = 'owner';

ALTER TABLE users ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS sessions_user_active_idx
  ON sessions (user_id)
  WHERE revoked_at IS NULL;

CREATE INDEX IF NOT EXISTS sessions_expires_at_idx
  ON sessions (expires_at);
