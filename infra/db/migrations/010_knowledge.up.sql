BEGIN;
CREATE TABLE knowledge_entries (
  workspace_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL,
  original_text text NOT NULL CHECK (length(original_text) BETWEEN 1 AND 60000),
  original_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, id),
  FOREIGN KEY (owner_id, workspace_id) REFERENCES memberships(user_id, workspace_id)
);
CREATE INDEX knowledge_owner_idx ON knowledge_entries (workspace_id, owner_id, created_at DESC);
CREATE TABLE knowledge_versions (
  workspace_id uuid NOT NULL,
  entry_id uuid NOT NULL,
  revision integer NOT NULL CHECK (revision > 0),
  draft jsonb NOT NULL,
  search_text text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, entry_id, revision),
  FOREIGN KEY (workspace_id, entry_id) REFERENCES knowledge_entries(workspace_id, id)
);
GRANT SELECT, INSERT ON knowledge_entries, knowledge_versions TO policybridge_app;
COMMIT;
