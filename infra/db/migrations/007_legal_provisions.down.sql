BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM documents WHERE legal_only)
    OR EXISTS (SELECT 1 FROM legal_sources) THEN
    RAISE EXCEPTION 'Archive and remove legal staging records before rollback';
  END IF;
END $$;
DROP TABLE provision_lineage, provision_versions, provisions, legal_instruments,
  legal_events, legal_sources, legal_curators;
ALTER TABLE documents DROP COLUMN legal_only;
COMMIT;
