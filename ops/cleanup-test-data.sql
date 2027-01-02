-- Test-data cleanup: DRY RUN first (SELECTs). NEVER delete Pilates With Neelam CB-068438.
-- Run deletes only after Nakul approves the exact studio list shown by the SELECTs.
SELECT id,name,setup_ref,email,status,created_at FROM studios
 WHERE name ILIKE '%test%' OR name ILIKE '%probe%' OR setup_ref IN ('CB-03A821','CB-79FE7C')
 ORDER BY id;
SELECT id,ref,name,phone,status FROM leads WHERE name ILIKE '%test%' OR phone LIKE '%99999%';
-- After approval, per studio id from above (repeat / use ANY array):
-- BEGIN;
-- DELETE FROM bookings WHERE studio_id = ANY(ARRAY[<ids>]);
-- DELETE FROM classes  WHERE studio_id = ANY(ARRAY[<ids>]);
-- DELETE FROM students WHERE studio_id = ANY(ARRAY[<ids>]);
-- DELETE FROM payments WHERE studio_id = ANY(ARRAY[<ids>]);
-- DELETE FROM messages WHERE studio_id = ANY(ARRAY[<ids>]);
-- DELETE FROM subscriptions WHERE studio_id = ANY(ARRAY[<ids>]);
-- DELETE FROM settings WHERE studio_id = ANY(ARRAY[<ids>]);
-- DELETE FROM meta_connections WHERE studio_id = ANY(ARRAY[<ids>]);
-- DELETE FROM users WHERE studio_id = ANY(ARRAY[<ids>]);  -- sessions/auth_tokens cascade
-- DELETE FROM studios WHERE id = ANY(ARRAY[<ids>]) AND setup_ref IS DISTINCT FROM 'CB-068438';
-- COMMIT;  -- verify counts before commit; ROLLBACK if Neelam appears anywhere
