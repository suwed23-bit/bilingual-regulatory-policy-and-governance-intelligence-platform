-- Run with psql as the migration operator, with owner_id and workspace_name set.
BEGIN;

INSERT INTO workspaces (name)
VALUES (:'workspace_name')
RETURNING id AS personal_workspace_id \gset

INSERT INTO memberships (user_id, workspace_id, role, status)
VALUES (:'owner_id', :'personal_workspace_id', 'owner', 'active');

UPDATE workspaces SET corpus_personal_owner_id = :'owner_id'
WHERE id = :'personal_workspace_id';

COMMIT;
\echo Created personal corpus workspace :personal_workspace_id
