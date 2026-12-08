BEGIN;

CREATE TABLE corpus_members (
  workspace_id uuid NOT NULL,
  user_id uuid NOT NULL,
  role text NOT NULL CHECK (role IN ('contributor','reviewer','rights','admin','evaluator')),
  PRIMARY KEY (workspace_id,user_id,role),
  FOREIGN KEY (user_id,workspace_id) REFERENCES memberships(user_id,workspace_id)
);

CREATE TABLE corpus_sources (
  workspace_id uuid NOT NULL REFERENCES workspaces(id),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  creator_id uuid NOT NULL,
  metadata jsonb NOT NULL,
  rights_status text NOT NULL DEFAULT 'pending' CHECK (rights_status IN ('pending','approved','denied','revoked')),
  rights jsonb,
  rights_revision integer NOT NULL DEFAULT 0,
  PRIMARY KEY (workspace_id,id),
  FOREIGN KEY (creator_id,workspace_id) REFERENCES memberships(user_id,workspace_id)
);

CREATE TABLE corpus_entries (
  workspace_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  source_id uuid NOT NULL,
  creator_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('pair','term')),
  reference boolean NOT NULL,
  origin text NOT NULL CHECK (origin IN ('human','machine','synthetic')),
  revision integer NOT NULL DEFAULT 1,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','submitted','reviewed','rejected')),
  reviewer_id uuid,
  PRIMARY KEY (workspace_id,id),
  FOREIGN KEY (workspace_id,source_id) REFERENCES corpus_sources(workspace_id,id),
  FOREIGN KEY (creator_id,workspace_id) REFERENCES memberships(user_id,workspace_id),
  FOREIGN KEY (reviewer_id,workspace_id) REFERENCES memberships(user_id,workspace_id),
  CHECK (NOT reference OR (kind = 'pair' AND origin = 'human')),
  CHECK (reviewer_id IS NULL OR creator_id <> reviewer_id)
);

CREATE TABLE corpus_entry_versions (
  workspace_id uuid NOT NULL,
  entry_id uuid NOT NULL,
  revision integer NOT NULL,
  content jsonb NOT NULL,
  actor_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id,entry_id,revision),
  FOREIGN KEY (workspace_id,entry_id) REFERENCES corpus_entries(workspace_id,id),
  FOREIGN KEY (actor_id,workspace_id) REFERENCES memberships(user_id,workspace_id)
);

CREATE TABLE corpus_snapshots (
  workspace_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  creator_id uuid NOT NULL,
  sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  payload text NOT NULL CHECK (octet_length(payload) <= 8388608),
  created_at timestamptz NOT NULL DEFAULT now(),
  invalidated_at timestamptz,
  PRIMARY KEY (workspace_id,id),
  FOREIGN KEY (creator_id,workspace_id) REFERENCES memberships(user_id,workspace_id)
);

CREATE TABLE corpus_events (
  workspace_id uuid NOT NULL,
  id bigint GENERATED ALWAYS AS IDENTITY,
  actor_id uuid NOT NULL,
  type text NOT NULL,
  target_id uuid NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id,id),
  FOREIGN KEY (actor_id,workspace_id) REFERENCES memberships(user_id,workspace_id)
);

CREATE INDEX corpus_source_status_idx ON corpus_sources (workspace_id,rights_status);
CREATE INDEX corpus_entry_queue_idx ON corpus_entries (workspace_id,kind,status,id);
GRANT SELECT ON corpus_members TO policybridge_app;
GRANT SELECT, INSERT ON corpus_sources,corpus_entries,corpus_entry_versions,corpus_snapshots TO policybridge_app;
GRANT SELECT, INSERT ON corpus_events TO policybridge_app;
GRANT USAGE ON SEQUENCE corpus_events_id_seq TO policybridge_app;
GRANT UPDATE (rights_status,rights,rights_revision) ON corpus_sources TO policybridge_app;
GRANT UPDATE (revision,status,reviewer_id) ON corpus_entries TO policybridge_app;
GRANT UPDATE (invalidated_at) ON corpus_snapshots TO policybridge_app;

COMMIT;
