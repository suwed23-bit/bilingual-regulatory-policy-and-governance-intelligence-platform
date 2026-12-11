BEGIN;
LOCK TABLE knowledge_entries, knowledge_versions IN ACCESS EXCLUSIVE MODE;
DO $$
BEGIN
  IF EXISTS (SELECT FROM knowledge_entries) THEN
    RAISE EXCEPTION 'Retained knowledge entries prevent rollback';
  END IF;
END $$;
DROP TABLE knowledge_versions, knowledge_entries;
COMMIT;
