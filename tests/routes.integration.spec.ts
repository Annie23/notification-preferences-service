import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { buildApp } from "../src/app.js";
import type {
  EvaluateInput,
  EvaluationResult,
  UpdatePreferencesInput,
  UserPreferencesView
} from "../src/domain/types.js";
import type { PreferencesServicePort } from "../src/services/preferences-service.js";

function createServiceStub(): PreferencesServicePort {
  return {
    getPreferences: vi.fn(async (userId: string): Promise<UserPreferencesView> => ({
      userId,
      preferences: [
        { notificationType: "transactional_email", channel: "email", enabled: true },
        { notificationType: "marketing_email", channel: "email", enabled: false }
      ],
      quietHours: null
    })),
    updatePreferences: vi.fn(
      async (userId: string, payload: UpdatePreferencesInput): Promise<UserPreferencesView> => ({
        userId,
        preferences: [
          {
            notificationType: payload.updates?.[0]?.notificationType ?? "marketing_email",
            channel: payload.updates?.[0]?.channel ?? "email",
            enabled: payload.updates?.[0]?.enabled ?? false
          }
        ],
        quietHours: payload.quietHours ?? null
      })
    ),
    evaluate: vi.fn(async (input: EvaluateInput): Promise<EvaluationResult> => {
      if (input.notificationType === "marketing_sms" && input.region === "EU") {
        return { decision: "deny", reason: "blocked_by_global_policy" };
      }
      return { decision: "allow", reason: "allowed" };
    })
  };
}

const BASE_EVALUATE_PAYLOAD = {
  userId: "user-1",
  region: "EU",
  datetime: "2026-05-21T21:30:00Z"
} as const;

const INVALID_PAIR_UPDATE_PAYLOAD = {
  updates: [
    {
      notificationType: "marketing_sms",
      channel: "email",
      enabled: false
    }
  ]
} as const;

function buildTestApp() {
  return buildApp({ service: createServiceStub() });
}

describe("routes integration", () => {
  it("serves openapi and docs endpoints", async () => {
    const app = buildTestApp();

    const openApiResponse = await request(app).get("/openapi.json").expect(200);
    expect(openApiResponse.body.openapi).toBe("3.0.3");

    const docsResponse = await request(app).get("/docs").expect(200);
    expect(docsResponse.text).toContain("Notification Preferences API");
  });

  it("validates update payloads and returns 400 for invalid notification/channel pairs", async () => {
    const app = buildTestApp();

    await request(app)
      .post("/users/user-1/preferences")
      .send(INVALID_PAIR_UPDATE_PAYLOAD)
      .expect(400);
  });

  it("rejects empty update payloads", async () => {
    const app = buildTestApp();

    const response = await request(app)
      .post("/users/user-1/preferences")
      .send({})
      .expect(400);

    expect(response.body.error).toBe("validation_error");
    expect(response.body.details).toEqual(
      expect.arrayContaining([expect.objectContaining({ message: "empty_update_payload" })])
    );
  });

  it("evaluates a valid request", async () => {
    const app = buildTestApp();

    const response = await request(app)
      .post("/evaluate")
      .send({
        ...BASE_EVALUATE_PAYLOAD,
        notificationType: "marketing_sms",
        channel: "sms"
      })
      .expect(200);

    expect(response.body).toEqual({
      decision: "deny",
      reason: "blocked_by_global_policy"
    });
  });

  it("returns 500 for unexpected service errors", async () => {
    const service = createServiceStub();
    vi.mocked(service.getPreferences).mockRejectedValueOnce(new Error("db temporarily unavailable"));
    const app = buildApp({ service });

    const response = await request(app).get("/users/user-1/preferences").expect(500);
    expect(response.body).toEqual({ error: "internal_error" });
  });

  it("returns 400 for malformed json body", async () => {
    const app = buildTestApp();

    const response = await request(app)
      .post("/evaluate")
      .set("content-type", "application/json")
      .send('{"userId":"user-1"')
      .expect(400);

    expect(response.body).toEqual({ error: "invalid_json" });
  });

  it("rejects unsupported channels", async () => {
    const app = buildTestApp();

    await request(app)
      .post("/evaluate")
      .send({
        ...BASE_EVALUATE_PAYLOAD,
        notificationType: "marketing_email",
        channel: "messenger"
      })
      .expect(400);
  });
});

