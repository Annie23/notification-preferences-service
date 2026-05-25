WITH ranked_policies AS (
  SELECT
    id,
    ROW_NUMBER() OVER (
      PARTITION BY notification_type, channel, region, is_active
      ORDER BY created_at DESC, id DESC
    ) AS row_number
  FROM global_policies
)
DELETE FROM global_policies AS gp
USING ranked_policies AS rp
WHERE gp.id = rp.id
  AND rp.row_number > 1;

ALTER TABLE global_policies
  ADD CONSTRAINT global_policies_scope_status_unique
  UNIQUE NULLS NOT DISTINCT (notification_type, channel, region, is_active);

