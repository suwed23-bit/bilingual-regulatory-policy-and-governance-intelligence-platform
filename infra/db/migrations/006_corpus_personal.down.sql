BEGIN;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM workspaces WHERE corpus_personal_owner_id IS NOT NULL)
    OR EXISTS (SELECT 1 FROM corpus_entries WHERE status = 'owner-checked') THEN
    RAISE EXCEPTION 'Archive and remove personal workspaces and their corpus records before rollback';
  END IF;
END $$;

ALTER TABLE corpus_entries DROP CONSTRAINT corpus_entries_owner_check;
ALTER TABLE corpus_entries DROP CONSTRAINT corpus_entries_status_check;
ALTER TABLE corpus_entries ADD CONSTRAINT corpus_entries_status_check
  CHECK (status IN ('draft','submitted','reviewed','rejected'));
ALTER TABLE workspaces DROP COLUMN corpus_personal_owner_id;

COMMIT;
