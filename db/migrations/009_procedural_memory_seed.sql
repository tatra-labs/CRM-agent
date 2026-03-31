-- Optional seed for Phase 7 procedural memory (DB override of static fallback in loader).
INSERT INTO procedural_memories (name, version, content, is_active)
VALUES (
  'tatra_supervisor_v1',
  1,
  'Procedural playbook (DB seed v1). Override content via admin; loader falls back to code if inactive/missing.',
  true
)
ON CONFLICT (name, version) DO NOTHING;
