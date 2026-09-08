INSERT INTO organizations (id, name)
VALUES ('00000000-0000-0000-0000-000000000001', 'PackCheck 内部试用组织')
ON CONFLICT (id) DO NOTHING;

INSERT INTO users (id, email, display_name, password_hash, status)
VALUES (
  '00000000-0000-0000-0000-000000000002',
  'internal@packcheck.local',
  'PackCheck 内部用户',
  'internal-pilot-no-login',
  'active'
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO memberships (organization_id, user_id, role)
VALUES (
  '00000000-0000-0000-0000-000000000001',
  '00000000-0000-0000-0000-000000000002',
  'owner'
)
ON CONFLICT (organization_id, user_id) DO NOTHING;
