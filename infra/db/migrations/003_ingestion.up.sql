BEGIN;

CREATE TABLE ingestion_jobs (
  workspace_id uuid NOT NULL,
  document_id uuid NOT NULL,
  uploader_id uuid NOT NULL,
  request_key uuid NOT NULL,
  object_key uuid NOT NULL UNIQUE,
  sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  byte_size integer NOT NULL CHECK (byte_size BETWEEN 1 AND 5242880),
  media text NOT NULL CHECK (media IN ('pdf', 'text')),
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'processing', 'ready', 'needs_ocr', 'failed')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 2),
  lease_id uuid,
  lease_until timestamptz,
  version_sequence integer,
  anchors jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, document_id),
  UNIQUE (workspace_id, uploader_id, request_key),
  FOREIGN KEY (workspace_id, document_id) REFERENCES documents(workspace_id, id),
  FOREIGN KEY (uploader_id, workspace_id) REFERENCES memberships(user_id, workspace_id),
  FOREIGN KEY (workspace_id, document_id, version_sequence)
    REFERENCES document_versions(workspace_id, document_id, sequence),
  CHECK ((status = 'processing') = (lease_id IS NOT NULL AND lease_until IS NOT NULL)),
  CHECK ((status IN ('ready', 'needs_ocr')) = (version_sequence IS NOT NULL AND anchors IS NOT NULL))
);

CREATE INDEX ingestion_queue_idx ON ingestion_jobs (created_at, document_id)
  WHERE status IN ('queued', 'processing');
GRANT INSERT ON documents, document_versions, document_acl TO policybridge_app;
GRANT SELECT, INSERT ON ingestion_jobs TO policybridge_app;
GRANT UPDATE (status, attempts, lease_id, lease_until, version_sequence, anchors)
  ON ingestion_jobs TO policybridge_app;

COMMIT;
