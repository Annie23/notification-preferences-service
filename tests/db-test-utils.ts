import { pool } from "../src/db/pool.js";

export async function resetAndSeedDatabaseForTests(): Promise<void> {
  await pool.query(`
    TRUNCATE TABLE user_preferences, quiet_hours, users, default_preferences, global_policies
    RESTART IDENTITY CASCADE;
  `);

  await pool.query(`
    INSERT INTO default_preferences(notification_type, channel, enabled)
    VALUES
      ('transactional_email', 'email', true),
      ('marketing_email', 'email', false),
      ('marketing_sms', 'sms', false),
      ('marketing_push', 'push', true),
      ('transactional_push', 'push', true)
    ON CONFLICT (notification_type, channel) DO UPDATE
    SET enabled = EXCLUDED.enabled;
  `);

  await pool.query(`
    INSERT INTO global_policies(notification_type, channel, region, is_active, reason)
    VALUES ('marketing_sms', 'sms', 'EU', true, 'blocked_by_global_policy')
    ON CONFLICT (notification_type, channel, region, is_active) DO UPDATE
    SET reason = EXCLUDED.reason;
  `);
}

export async function closeTestPool(): Promise<void> {
  await pool.end();
}

export async function countUserPreferenceRows(userId: string): Promise<number> {
  const result = await pool.query<{ count: string }>(
    `
    SELECT COUNT(*)::text AS count
    FROM user_preferences
    WHERE user_id = $1
    `,
    [userId]
  );
  return Number(result.rows[0]?.count ?? "0");
}

export async function countQuietHoursRows(userId: string): Promise<number> {
  const result = await pool.query<{ count: string }>(
    `
    SELECT COUNT(*)::text AS count
    FROM quiet_hours
    WHERE user_id = $1
    `,
    [userId]
  );
  return Number(result.rows[0]?.count ?? "0");
}

