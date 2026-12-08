BEGIN;
ALTER TABLE documents ADD COLUMN legal_only boolean NOT NULL DEFAULT false;
GRANT UPDATE (legal_only) ON documents TO policybridge_app;

CREATE TABLE legal_curators (
  workspace_id uuid NOT NULL,
  user_id uuid NOT NULL,
  PRIMARY KEY (workspace_id, user_id),
  FOREIGN KEY (user_id, workspace_id) REFERENCES memberships(user_id, workspace_id)
);
CREATE TABLE legal_sources (
  workspace_id uuid NOT NULL REFERENCES workspaces(id),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  metadata jsonb NOT NULL,
  search_text text NOT NULL,
  original_export boolean NOT NULL DEFAULT false,
  rights text NOT NULL DEFAULT 'pending' CHECK (rights IN ('pending','permitted','denied','revoked')),
  revision integer NOT NULL DEFAULT 1,
  PRIMARY KEY (workspace_id,id)
);
CREATE TABLE legal_events (
  workspace_id uuid NOT NULL,
  source_id uuid NOT NULL,
  id bigint GENERATED ALWAYS AS IDENTITY,
  actor_id uuid NOT NULL,
  action text NOT NULL,
  detail jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id,id),
  FOREIGN KEY (workspace_id,source_id) REFERENCES legal_sources(workspace_id,id),
  FOREIGN KEY (actor_id,workspace_id) REFERENCES memberships(user_id,workspace_id)
);
CREATE TABLE legal_instruments (
  workspace_id uuid NOT NULL,
  document_id uuid NOT NULL,
  source_id uuid NOT NULL,
  PRIMARY KEY (workspace_id,document_id),
  UNIQUE (workspace_id,source_id),
  FOREIGN KEY (workspace_id,document_id) REFERENCES documents(workspace_id,id),
  FOREIGN KEY (workspace_id,source_id) REFERENCES legal_sources(workspace_id,id)
);
CREATE TABLE provisions (
  workspace_id uuid NOT NULL,
  document_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  current_revision integer NOT NULL DEFAULT 1,
  PRIMARY KEY (workspace_id,document_id,id),
  FOREIGN KEY (workspace_id,document_id) REFERENCES legal_instruments(workspace_id,document_id)
);
CREATE TABLE provision_versions (
  workspace_id uuid NOT NULL,
  document_id uuid NOT NULL,
  provision_id uuid NOT NULL,
  revision integer NOT NULL CHECK (revision > 0),
  document_sequence integer NOT NULL,
  parent_id uuid,
  parent_revision integer,
  number text NOT NULL,
  sort_order integer NOT NULL,
  kind text NOT NULL CHECK (kind IN ('section','subsection','schedule')),
  spans jsonb NOT NULL,
  source_text text NOT NULL,
  corrected_text text,
  search_text text NOT NULL,
  state text NOT NULL CHECK (state IN ('uncertain','reviewed','superseded')),
  actor_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id,document_id,provision_id,revision),
  UNIQUE (workspace_id,document_id,document_sequence,provision_id,revision),
  FOREIGN KEY (workspace_id,document_id,provision_id) REFERENCES provisions(workspace_id,document_id,id),
  FOREIGN KEY (workspace_id,document_id,document_sequence) REFERENCES document_versions(workspace_id,document_id,sequence),
  FOREIGN KEY (workspace_id,document_id,document_sequence,parent_id,parent_revision)
    REFERENCES provision_versions(workspace_id,document_id,document_sequence,provision_id,revision),
  FOREIGN KEY (actor_id,workspace_id) REFERENCES memberships(user_id,workspace_id),
  CHECK ((parent_id IS NULL) = (parent_revision IS NULL)),
  CHECK (parent_id IS DISTINCT FROM provision_id)
);
CREATE TABLE provision_lineage (
  workspace_id uuid NOT NULL,
  document_id uuid NOT NULL,
  before_id uuid NOT NULL,
  before_revision integer NOT NULL,
  after_id uuid NOT NULL,
  after_revision integer NOT NULL,
  action text NOT NULL CHECK (action IN ('revise','split','merge')),
  PRIMARY KEY (workspace_id,document_id,before_id,before_revision,after_id,after_revision),
  FOREIGN KEY (workspace_id,document_id,before_id,before_revision)
    REFERENCES provision_versions(workspace_id,document_id,provision_id,revision),
  FOREIGN KEY (workspace_id,document_id,after_id,after_revision)
    REFERENCES provision_versions(workspace_id,document_id,provision_id,revision)
);
CREATE INDEX provision_source_order ON provision_versions (workspace_id,document_id,document_sequence,sort_order);
GRANT SELECT ON legal_curators TO policybridge_app;
GRANT SELECT, INSERT ON legal_sources, legal_events, legal_instruments, provisions, provision_versions, provision_lineage TO policybridge_app;
GRANT UPDATE (rights,revision,original_export) ON legal_sources TO policybridge_app;
GRANT UPDATE (current_revision) ON provisions TO policybridge_app;
GRANT USAGE ON SEQUENCE legal_events_id_seq TO policybridge_app;
COMMIT;
