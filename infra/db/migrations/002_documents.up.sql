BEGIN;

CREATE TABLE documents (
  workspace_id uuid NOT NULL REFERENCES workspaces(id),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  title_en text NOT NULL CHECK (length(title_en) BETWEEN 1 AND 240),
  title_dv text NOT NULL CHECK (length(title_dv) BETWEEN 1 AND 240),
  visibility text NOT NULL CHECK (visibility IN ('workspace', 'restricted')),
  owner_id uuid NOT NULL,
  creator_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, id),
  FOREIGN KEY (owner_id, workspace_id) REFERENCES memberships(user_id, workspace_id),
  FOREIGN KEY (creator_id, workspace_id) REFERENCES memberships(user_id, workspace_id)
);

CREATE TABLE document_versions (
  workspace_id uuid NOT NULL,
  document_id uuid NOT NULL,
  sequence integer NOT NULL CHECK (sequence > 0),
  object_key uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  byte_size integer NOT NULL CHECK (byte_size >= 0),
  sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, document_id, sequence),
  FOREIGN KEY (workspace_id, document_id) REFERENCES documents(workspace_id, id)
);

CREATE TABLE document_acl (
  workspace_id uuid NOT NULL,
  document_id uuid NOT NULL,
  user_id uuid NOT NULL,
  PRIMARY KEY (workspace_id, document_id, user_id),
  FOREIGN KEY (workspace_id, document_id) REFERENCES documents(workspace_id, id),
  FOREIGN KEY (user_id, workspace_id) REFERENCES memberships(user_id, workspace_id)
);

GRANT SELECT ON documents, document_versions, document_acl TO policybridge_app;
COMMIT;
