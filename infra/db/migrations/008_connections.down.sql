BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM source_connections) THEN
    RAISE EXCEPTION 'Preserve and remove retained connections before schema rollback';
  END IF;
END $$;
DROP TABLE source_connection_events, source_connections;
COMMIT;
