import { pool } from "./pool.js";

async function run() {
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

  console.log("Seed completed");
  await pool.end();
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});

