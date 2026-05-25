import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import pino from "pino";
import { buildApp } from "../src/app.js";
import { PreferencesRepository } from "../src/repositories/preferences-repository.js";
import { PreferencesService, type PreferencesRepositoryPort } from "../src/services/preferences-service.js";
import {
  closeTestPool,
  countQuietHoursRows,
  countUserPreferenceRows,
  resetAndSeedDatabaseForTests
} from "./db-test-utils.js";

const runDbIntegration = process.env.RUN_DB_INTEGRATION === "true";
const QUIET_HOURS = {
  startLocal: "22:00",
  endLocal: "08:00",
  timezone: "UTC"
} as const;

function withFailureOnSecondPreferenceWrite(base: PreferencesRepositoryPort): PreferencesRepositoryPort {
  return {
    withTransaction: async (work) =>
      base.withTransaction(async (txRepo) => {
        let preferenceWriteCount = 0;

        const wrappedTxRepo: PreferencesRepositoryPort = {
          withTransaction: txRepo.withTransaction.bind(txRepo),
          ensureUser: txRepo.ensureUser.bind(txRepo),
          getDefaultEnabled: txRepo.getDefaultEnabled.bind(txRepo),
          getUserEnabled: txRepo.getUserEnabled.bind(txRepo),
          isBlockedByGlobalPolicy: txRepo.isBlockedByGlobalPolicy.bind(txRepo),
          getQuietHours: txRepo.getQuietHours.bind(txRepo),
          upsertPreference: async (userId, type, channel, enabled) => {
            preferenceWriteCount += 1;
            if (preferenceWriteCount === 2) {
              throw new Error("simulated_db_failure_mid_transaction");
            }
            await txRepo.upsertPreference(userId, type, channel, enabled);
          },
          upsertQuietHours: txRepo.upsertQuietHours.bind(txRepo),
          getAllEffectivePreferences: txRepo.getAllEffectivePreferences.bind(txRepo)
        };

        return work(wrappedTxRepo);
      }),
    ensureUser: base.ensureUser.bind(base),
    getDefaultEnabled: base.getDefaultEnabled.bind(base),
    getUserEnabled: base.getUserEnabled.bind(base),
    isBlockedByGlobalPolicy: base.isBlockedByGlobalPolicy.bind(base),
    getQuietHours: base.getQuietHours.bind(base),
    upsertPreference: base.upsertPreference.bind(base),
    upsertQuietHours: base.upsertQuietHours.bind(base),
    getAllEffectivePreferences: base.getAllEffectivePreferences.bind(base)
  };
}

describe.skipIf(!runDbIntegration)("routes db integration", () => {
  const app = buildApp();

  beforeEach(async () => {
    await resetAndSeedDatabaseForTests();
  });

  afterAll(async () => {
    await closeTestPool();
  });

  it("persists preference updates and returns effective preferences", async () => {
    const userId = "db-user-1";

    const updateResponse = await request(app)
      .post(`/users/${userId}/preferences`)
      .send({
        updates: [
          {
            notificationType: "marketing_email",
            channel: "email",
            enabled: true
          }
        ],
        quietHours: QUIET_HOURS
      })
      .expect(200);

    expect(updateResponse.body.userId).toBe(userId);
    expect(updateResponse.body.quietHours).toEqual(QUIET_HOURS);
    expect(updateResponse.body.preferences).toEqual(
      expect.arrayContaining([
        { notificationType: "marketing_email", channel: "email", enabled: true },
        { notificationType: "transactional_email", channel: "email", enabled: true }
      ])
    );

    const getResponse = await request(app).get(`/users/${userId}/preferences`).expect(200);
    expect(getResponse.body.quietHours).toEqual(QUIET_HOURS);
    expect(getResponse.body.preferences).toEqual(
      expect.arrayContaining([{ notificationType: "marketing_email", channel: "email", enabled: true }])
    );
  });

  it("evaluates decisions using persisted defaults, global policies, and quiet hours", async () => {
    const userId = "db-user-2";

    const policyResult = await request(app)
      .post("/evaluate")
      .send({
        userId,
        notificationType: "marketing_sms",
        channel: "sms",
        region: "EU",
        datetime: "2026-05-21T21:30:00Z"
      })
      .expect(200);

    expect(policyResult.body).toEqual({
      decision: "deny",
      reason: "blocked_by_global_policy"
    });

    await request(app)
      .post(`/users/${userId}/preferences`)
      .send({
        quietHours: QUIET_HOURS
      })
      .expect(200);

    const quietHoursResult = await request(app)
      .post("/evaluate")
      .send({
        userId,
        notificationType: "marketing_push",
        channel: "push",
        region: "US",
        datetime: "2026-05-21T23:30:00Z"
      })
      .expect(200);

    expect(quietHoursResult.body).toEqual({
      decision: "deny",
      reason: "blocked_by_quiet_hours"
    });
  });

  it("applies repeated update commands idempotently", async () => {
    const userId = "db-user-3";
    const payload = {
      updates: [
        {
          notificationType: "marketing_email",
          channel: "email",
          enabled: false
        }
      ],
      quietHours: QUIET_HOURS
    };

    const first = await request(app).post(`/users/${userId}/preferences`).send(payload).expect(200);
    const second = await request(app).post(`/users/${userId}/preferences`).send(payload).expect(200);

    expect(second.body).toEqual(first.body);
    expect(await countUserPreferenceRows(userId)).toBe(1);
    expect(await countQuietHoursRows(userId)).toBe(1);

    const current = await request(app).get(`/users/${userId}/preferences`).expect(200);
    expect(current.body.preferences).toEqual(
      expect.arrayContaining([{ notificationType: "marketing_email", channel: "email", enabled: false }])
    );
    expect(current.body.quietHours).toEqual(payload.quietHours);
  });

  it("rolls back all writes when a mid-transaction failure happens", async () => {
    const userId = "db-user-rollback";
    const failingRepo = withFailureOnSecondPreferenceWrite(new PreferencesRepository());
    const failingService = new PreferencesService(failingRepo, pino({ enabled: false }));
    const failingApp = buildApp({ service: failingService });

    const response = await request(failingApp)
      .post(`/users/${userId}/preferences`)
      .send({
        updates: [
          { notificationType: "marketing_email", channel: "email", enabled: true },
          { notificationType: "marketing_push", channel: "push", enabled: false }
        ],
        quietHours: QUIET_HOURS
      })
      .expect(500);

    expect(response.body).toEqual({ error: "internal_error" });
    expect(await countUserPreferenceRows(userId)).toBe(0);
    expect(await countQuietHoursRows(userId)).toBe(0);

    const current = await request(failingApp).get(`/users/${userId}/preferences`).expect(200);
    expect(current.body.quietHours).toBeNull();
    expect(current.body.preferences).toEqual(
      expect.arrayContaining([{ notificationType: "marketing_email", channel: "email", enabled: false }])
    );
  });
});

