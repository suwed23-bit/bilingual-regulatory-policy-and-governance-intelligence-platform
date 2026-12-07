BEGIN;
DROP TABLE ingestion_jobs;
REVOKE INSERT ON documents, document_versions, document_acl FROM policybridge_app;
COMMIT;
