BEGIN;

CREATE TABLE translation_jobs (
  workspace_id uuid NOT NULL,
  document_id uuid NOT NULL,
  version_sequence integer NOT NULL,
  anchor_number integer NOT NULL CHECK (anchor_number > 0),
  source_language text NOT NULL CHECK (source_language IN ('en', 'dv')),
  requested_by uuid NOT NULL,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'processing', 'ready', 'failed')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 2),
  lease_id uuid,
  lease_until timestamptz,
  model text,
  revision integer NOT NULL DEFAULT 0 CHECK (revision >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, document_id, version_sequence, anchor_number, source_language),
  FOREIGN KEY (workspace_id, document_id, version_sequence)
    REFERENCES document_versions(workspace_id, document_id, sequence),
  FOREIGN KEY (requested_by, workspace_id) REFERENCES memberships(user_id, workspace_id),
  CHECK ((status = 'processing') = (lease_id IS NOT NULL AND lease_until IS NOT NULL)),
  CHECK ((status = 'ready') = (revision > 0 AND model IS NOT NULL))
);

CREATE TABLE translation_revisions (
  workspace_id uuid NOT NULL,
  document_id uuid NOT NULL,
  version_sequence integer NOT NULL,
  anchor_number integer NOT NULL,
  source_language text NOT NULL,
  revision integer NOT NULL CHECK (revision > 0),
  text text NOT NULL CHECK (length(text) BETWEEN 1 AND 8000),
  actor_id uuid NOT NULL,
  reviewed boolean NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, document_id, version_sequence, anchor_number, source_language, revision),
  FOREIGN KEY (workspace_id, document_id, version_sequence, anchor_number, source_language)
    REFERENCES translation_jobs(workspace_id, document_id, version_sequence, anchor_number, source_language),
  FOREIGN KEY (actor_id, workspace_id) REFERENCES memberships(user_id, workspace_id)
);

CREATE UNIQUE INDEX translation_workspace_active ON translation_jobs (workspace_id)
  WHERE status IN ('queued', 'processing');
CREATE INDEX translation_queue_idx ON translation_jobs (created_at)
  WHERE status IN ('queued', 'processing');
GRANT SELECT, INSERT ON translation_jobs, translation_revisions TO policybridge_app;
GRANT UPDATE (status, attempts, lease_id, lease_until, model, revision)
  ON translation_jobs TO policybridge_app;

COMMIT;
