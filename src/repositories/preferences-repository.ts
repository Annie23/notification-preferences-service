import { Pool, type PoolClient } from "pg";
import { pool } from "../db/pool.js";
import type {
  Channel,
  EffectivePreference,
  NotificationType,
  QuietHours
} from "../domain/types.js";
import type { PreferencesRepositoryPort } from "../services/preferences-service.js";

interface EnabledRow {
  enabled: boolean;
}

interface QuietHoursRow {
  start_local: string;
  end_local: string;
  timezone: string;
}

interface PreferenceRow {
  notification_type: NotificationType;
  channel: Channel;
  enabled: boolean;
}

export class PreferencesRepository implements PreferencesRepositoryPort {
  constructor(private readonly db: Pick<Pool, "query" | "connect"> | PoolClient = pool) {}

  async withTransaction<T>(work: (repo: PreferencesRepositoryPort) => Promise<T>): Promise<T> {
    if (!(this.db instanceof Pool)) {
      return work(this);
    }

    const client = await this.db.connect();
    try {
      await client.query("BEGIN");
      const txRepository = new PreferencesRepository(client);
      const result = await work(txRepository);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async ensureUser(userId: string, region = "GLOBAL", timezone = "UTC"): Promise<void> {
    await this.db.query(
      `
      INSERT INTO users(id, region, timezone)
      VALUES ($1, $2, $3)
      ON CONFLICT (id) DO NOTHING
      `,
      [userId, region, timezone]
    );
  }

  async getDefaultEnabled(type: NotificationType, channel: Channel): Promise<boolean> {
    const r = await this.db.query<EnabledRow>(
      `
      SELECT enabled FROM default_preferences
      WHERE notification_type = $1 AND channel = $2
      `,
      [type, channel]
    );
    return r.rowCount ? Boolean(r.rows[0].enabled) : false;
  }

  async getUserEnabled(
    userId: string,
    type: NotificationType,
    channel: Channel
  ): Promise<boolean | null> {
    const r = await this.db.query<EnabledRow>(
      `
      SELECT enabled FROM user_preferences
      WHERE user_id = $1 AND notification_type = $2 AND channel = $3
      `,
      [userId, type, channel]
    );
    return r.rowCount ? Boolean(r.rows[0].enabled) : null;
  }

  async isBlockedByGlobalPolicy(
    type: NotificationType,
    channel: Channel,
    region: string
  ): Promise<boolean> {
    const r = await this.db.query(
      `
      SELECT 1
      FROM global_policies
      WHERE is_active = true
        AND (notification_type IS NULL OR notification_type = $1)
        AND (channel IS NULL OR channel = $2)
        AND (region IS NULL OR region = $3)
      LIMIT 1
      `,
      [type, channel, region]
    );
    return (r.rowCount ?? 0) > 0;
  }

  async getQuietHours(userId: string): Promise<QuietHours | null> {
    const r = await this.db.query<QuietHoursRow>(
      `
      SELECT start_local::text, end_local::text, timezone
      FROM quiet_hours
      WHERE user_id = $1
      `,
      [userId]
    );
    if (!r.rowCount) {
      return null;
    }

    return {
      startLocal: r.rows[0].start_local.slice(0, 5),
      endLocal: r.rows[0].end_local.slice(0, 5),
      timezone: r.rows[0].timezone
    };
  }

  async upsertPreference(
    userId: string,
    type: NotificationType,
    channel: Channel,
    enabled: boolean
  ): Promise<void> {
    await this.db.query(
      `
      INSERT INTO user_preferences(user_id, notification_type, channel, enabled)
      VALUES ($1, $2, $3, $4)
      ON CONFLICT (user_id, notification_type, channel)
      DO UPDATE SET enabled = EXCLUDED.enabled, updated_at = NOW()
      `,
      [userId, type, channel, enabled]
    );
  }

  async upsertQuietHours(userId: string, quiet: QuietHours): Promise<void> {
    await this.db.query(
      `
      INSERT INTO quiet_hours(user_id, start_local, end_local, timezone)
      VALUES ($1, $2, $3, $4)
      ON CONFLICT (user_id)
      DO UPDATE SET
        start_local = EXCLUDED.start_local,
        end_local = EXCLUDED.end_local,
        timezone = EXCLUDED.timezone,
        updated_at = NOW()
      `,
      [userId, quiet.startLocal, quiet.endLocal, quiet.timezone]
    );
  }

  async getAllEffectivePreferences(userId: string): Promise<EffectivePreference[]> {
    const defaults = await this.db.query<PreferenceRow>(`
      SELECT notification_type, channel, enabled
      FROM default_preferences
      ORDER BY notification_type, channel
    `);

    const overrides = await this.db.query<PreferenceRow>(
      `
      SELECT notification_type, channel, enabled
      FROM user_preferences
      WHERE user_id = $1
      `,
      [userId]
    );

    const map = new Map<string, boolean>();
    for (const row of defaults.rows) {
      map.set(`${row.notification_type}:${row.channel}`, Boolean(row.enabled));
    }
    for (const row of overrides.rows) {
      map.set(`${row.notification_type}:${row.channel}`, Boolean(row.enabled));
    }

    return [...map.entries()].map(([key, enabled]) => {
      const [notificationType, channel] = key.split(":") as [NotificationType, Channel];
      return { notificationType, channel, enabled };
    });
  }
}

