import pino from "pino";
import { describe, expect, it } from "vitest";
import type {
  Channel,
  EffectivePreference,
  NotificationType,
  QuietHours
} from "../src/domain/types.js";
import { PreferencesService, type PreferencesRepositoryPort } from "../src/services/preferences-service.js";

class InMemoryPreferencesRepository implements PreferencesRepositoryPort {
  private readonly defaults = new Map<string, boolean>([
    ["transactional_email:email", true],
    ["marketing_email:email", false],
    ["marketing_sms:sms", false],
    ["transactional_push:push", true],
    ["marketing_push:push", true]
  ]);

  public readonly overrides = new Map<string, boolean>();
  public readonly quietHours = new Map<string, QuietHours>();
  public preferenceWriteCount = 0;
  public quietHoursWriteCount = 0;
  public failOnPreferenceKey: string | null = null;

  async withTransaction<T>(work: (repo: PreferencesRepositoryPort) => Promise<T>): Promise<T> {
    const overridesSnapshot = new Map(this.overrides);
    const quietHoursSnapshot = new Map(this.quietHours);
    const preferenceWriteCountSnapshot = this.preferenceWriteCount;
    const quietHoursWriteCountSnapshot = this.quietHoursWriteCount;

    try {
      return await work(this);
    } catch (error) {
      this.overrides.clear();
      for (const [key, value] of overridesSnapshot.entries()) {
        this.overrides.set(key, value);
      }

      this.quietHours.clear();
      for (const [key, value] of quietHoursSnapshot.entries()) {
        this.quietHours.set(key, value);
      }

      this.preferenceWriteCount = preferenceWriteCountSnapshot;
      this.quietHoursWriteCount = quietHoursWriteCountSnapshot;
      throw error;
    }
  }

  async ensureUser(_userId: string): Promise<void> {
  }

  async getDefaultEnabled(type: NotificationType, channel: Channel): Promise<boolean> {
    return this.defaults.get(`${type}:${channel}`) ?? false;
  }

  async getUserEnabled(userId: string, type: NotificationType, channel: Channel): Promise<boolean | null> {
    const key = `${userId}:${type}:${channel}`;
    return this.overrides.has(key) ? (this.overrides.get(key) ?? false) : null;
  }

  async isBlockedByGlobalPolicy(): Promise<boolean> {
    return false;
  }

  async getQuietHours(userId: string): Promise<QuietHours | null> {
    return this.quietHours.get(userId) ?? null;
  }

  async upsertPreference(
    userId: string,
    type: NotificationType,
    channel: Channel,
    enabled: boolean
  ): Promise<void> {
    if (this.failOnPreferenceKey === `${userId}:${type}:${channel}`) {
      throw new Error("simulated_write_failure");
    }

    this.preferenceWriteCount += 1;
    this.overrides.set(`${userId}:${type}:${channel}`, enabled);
  }

  async upsertQuietHours(userId: string, quiet: QuietHours): Promise<void> {
    this.quietHoursWriteCount += 1;
    this.quietHours.set(userId, quiet);
  }

  async getAllEffectivePreferences(userId: string): Promise<EffectivePreference[]> {
    const result = new Map(this.defaults);

    for (const [key, value] of this.overrides.entries()) {
      if (key.startsWith(`${userId}:`)) {
        const [, notificationType, channel] = key.split(":");
        result.set(`${notificationType}:${channel}`, value);
      }
    }

    return [...result.entries()].map(([key, enabled]) => {
      const [notificationType, channel] = key.split(":") as [NotificationType, Channel];
      return { notificationType, channel, enabled };
    });
  }
}

describe("preferences service", () => {
  it("keeps state stable when the same update command is applied twice", async () => {
    const repo = new InMemoryPreferencesRepository();
    const service = new PreferencesService(repo, pino({ enabled: false }));

    const payload = {
      updates: [{ notificationType: "marketing_email" as const, channel: "email" as const, enabled: false }],
      quietHours: {
        startLocal: "22:00",
        endLocal: "08:00",
        timezone: "Europe/Berlin"
      }
    };

    const first = await service.updatePreferences("user-1", payload);
    const second = await service.updatePreferences("user-1", payload);

    expect(second).toEqual(first);
    expect(repo.overrides.size).toBe(1);
    expect(repo.preferenceWriteCount).toBe(1);
    expect(repo.quietHoursWriteCount).toBe(1);
    expect(repo.quietHours.get("user-1")).toEqual(payload.quietHours);
  });

  it("applies duplicate updates in one command deterministically (last value wins)", async () => {
    const repo = new InMemoryPreferencesRepository();
    const service = new PreferencesService(repo, pino({ enabled: false }));

    await service.updatePreferences("user-2", {
      updates: [
        { notificationType: "marketing_email", channel: "email", enabled: true },
        { notificationType: "marketing_email", channel: "email", enabled: false }
      ]
    });

    expect(repo.preferenceWriteCount).toBe(1);
    expect(repo.overrides.get("user-2:marketing_email:email")).toBe(false);
  });

  it("rolls back all changes when one write fails", async () => {
    const repo = new InMemoryPreferencesRepository();
    const service = new PreferencesService(repo, pino({ enabled: false }));
    repo.failOnPreferenceKey = "user-3:marketing_push:push";

    await expect(
      service.updatePreferences("user-3", {
        updates: [
          { notificationType: "marketing_email", channel: "email", enabled: true },
          { notificationType: "marketing_push", channel: "push", enabled: false }
        ],
        quietHours: {
          startLocal: "22:00",
          endLocal: "08:00",
          timezone: "UTC"
        }
      })
    ).rejects.toThrow("simulated_write_failure");

    expect(repo.overrides.size).toBe(0);
    expect(repo.quietHours.size).toBe(0);
    expect(repo.preferenceWriteCount).toBe(0);
    expect(repo.quietHoursWriteCount).toBe(0);
  });
});

