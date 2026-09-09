CREATE TABLE IF NOT EXISTS rules (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  severity TEXT NOT NULL CHECK (severity IN ('required', 'suggestion')),
  instruction TEXT NOT NULL CHECK (length(trim(instruction)) > 0),
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  builtin BOOLEAN NOT NULL DEFAULT FALSE,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS rules_enabled_created_at_idx ON rules (enabled, created_at);

INSERT INTO rules (id, name, severity, instruction, enabled, builtin)
VALUES
  ('absolute-claims', '广告法禁用词', 'required', '检查国家级、最高级、最佳、第一、唯一、顶级、极致等绝对化用语。', TRUE, TRUE),
  ('medical-promises', '虚假宣传', 'required', '检查治疗、治愈、根治、彻底、立竿见影等医疗承诺。', TRUE, TRUE),
  ('medical-device-labels', '医疗器械标注', 'required', '检查注册证号、生产许可证号和执行标准等必要信息是否缺失。', TRUE, TRUE),
  ('exaggerated-efficacy', '功效夸大', 'required', '检查包治百病、药到病除、无效退款等夸大功效表述。', TRUE, TRUE),
  ('wording-quality', '用词优化', 'suggestion', '提出更专业、更准确且审慎的表达建议。', TRUE, TRUE),
  ('layout-readability', '排版可读性', 'suggestion', '检查信息层级和文字可读性并提出改进建议。', TRUE, TRUE),
  ('safety-information', '安全信息', 'suggestion', '建议补充必要的安全提示、适用人群和使用说明。', TRUE, TRUE)
ON CONFLICT (id) DO NOTHING;
