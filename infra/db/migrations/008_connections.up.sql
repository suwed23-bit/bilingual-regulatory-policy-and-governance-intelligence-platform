BEGIN;

CREATE TABLE source_connections (
  workspace_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  policy_document uuid NOT NULL,
  policy_sequence integer NOT NULL,
  anchor_kind text NOT NULL CHECK (anchor_kind IN ('page','line')),
  anchor_number integer NOT NULL CHECK (anchor_number > 0),
  span_start integer NOT NULL CHECK (span_start >= 0),
  span_end integer NOT NULL CHECK (span_end > span_start AND span_end - span_start <= 4000),
  passage text NOT NULL CHECK (length(passage) BETWEEN 1 AND 4000),
  legal_document uuid NOT NULL,
  legal_sequence integer NOT NULL,
  provision_id uuid NOT NULL,
  provision_revision integer NOT NULL,
  relation text NOT NULL CHECK (relation IN ('implements','refers_to')),
  creator uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  rationale text NOT NULL CHECK (length(rationale) BETWEEN 1 AND 2000),
  retracted boolean NOT NULL DEFAULT false,
  PRIMARY KEY (workspace_id,id),
  CHECK (policy_document <> legal_document),
  FOREIGN KEY (workspace_id,policy_document,policy_sequence)
    REFERENCES document_versions(workspace_id,document_id,sequence),
  FOREIGN KEY (workspace_id,legal_document,legal_sequence,provision_id,provision_revision)
    REFERENCES provision_versions(workspace_id,document_id,document_sequence,provision_id,revision),
  FOREIGN KEY (creator,workspace_id) REFERENCES memberships(user_id,workspace_id)
);

CREATE UNIQUE INDEX source_connections_active_unique ON source_connections
  (workspace_id,policy_document,policy_sequence,anchor_kind,anchor_number,span_start,span_end,
   legal_document,provision_id,provision_revision,relation) WHERE NOT retracted;
CREATE INDEX source_connections_policy ON source_connections (workspace_id,policy_document,id) WHERE NOT retracted;
CREATE INDEX source_connections_legal ON source_connections (workspace_id,legal_document,provision_id,id) WHERE NOT retracted;

CREATE TABLE source_connection_events (
  workspace_id uuid NOT NULL,
  connection_id uuid NOT NULL,
  revision integer NOT NULL,
  actor uuid NOT NULL,
  rationale text NOT NULL,
  retracted boolean NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id,connection_id,revision),
  FOREIGN KEY (workspace_id,connection_id) REFERENCES source_connections(workspace_id,id),
  FOREIGN KEY (actor,workspace_id) REFERENCES memberships(user_id,workspace_id)
);

GRANT SELECT, INSERT ON source_connections, source_connection_events TO policybridge_app;
GRANT UPDATE (revision,rationale,retracted) ON source_connections TO policybridge_app;

COMMIT;
