BEGIN;

ALTER TABLE workspaces ADD COLUMN corpus_personal_owner_id uuid;
ALTER TABLE workspaces ADD CONSTRAINT corpus_personal_owner_membership
  FOREIGN KEY (corpus_personal_owner_id, id) REFERENCES memberships(user_id, workspace_id);

ALTER TABLE corpus_entries DROP CONSTRAINT corpus_entries_status_check;
ALTER TABLE corpus_entries ADD CONSTRAINT corpus_entries_status_check
  CHECK (status IN ('draft','submitted','reviewed','rejected','owner-checked'));
ALTER TABLE corpus_entries ADD CONSTRAINT corpus_entries_owner_check
  CHECK (status <> 'owner-checked' OR (NOT reference AND reviewer_id IS NULL));

COMMIT;
