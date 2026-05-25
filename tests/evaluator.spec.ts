import { describe, expect, it } from "vitest";
import { evaluate } from "../src/domain/evaluator.js";
import type { EvaluateInput } from "../src/domain/types.js";

const baseInput: EvaluateInput = {
  userId: "user-1",
  notificationType: "marketing_email",
  channel: "email",
  region: "EU",
  datetime: "2026-05-21T21:30:00Z"
};

describe("evaluator", () => {
  it("uses defaults for new user", () => {
    const result = evaluate(baseInput, {
      defaultEnabled: false,
      userEnabled: null,
      hasGlobalBlock: false,
      quietHours: null
    });
    expect(result).toEqual({
      decision: "deny",
      reason: "disabled_by_default_preference"
    });
  });

  it("applies user override", () => {
    const result = evaluate(baseInput, {
      defaultEnabled: true,
      userEnabled: false,
      hasGlobalBlock: false,
      quietHours: null
    });
    expect(result).toEqual({
      decision: "deny",
      reason: "disabled_by_user_preference"
    });
  });

  it("blocks by quiet hours for marketing", () => {
    const result = evaluate(
      { ...baseInput, datetime: "2026-05-21T23:30:00Z" },
      {
        defaultEnabled: true,
        userEnabled: true,
        hasGlobalBlock: false,
        quietHours: {
          startLocal: "22:00",
          endLocal: "08:00",
          timezone: "UTC"
        }
      }
    );
    expect(result).toEqual({
      decision: "deny",
      reason: "blocked_by_quiet_hours"
    });
  });

  it("does not block transactional by quiet hours", () => {
    const result = evaluate(
      {
        ...baseInput,
        notificationType: "transactional_email",
        channel: "email",
        datetime: "2026-05-21T23:30:00Z"
      },
      {
        defaultEnabled: true,
        userEnabled: null,
        hasGlobalBlock: false,
        quietHours: {
          startLocal: "22:00",
          endLocal: "08:00",
          timezone: "UTC"
        }
      }
    );
    expect(result).toEqual({
      decision: "allow",
      reason: "allowed"
    });
  });

  it("global policy has top priority", () => {
    const result = evaluate(
      {
        ...baseInput,
        notificationType: "marketing_sms",
        channel: "sms"
      },
      {
        defaultEnabled: true,
        userEnabled: true,
        hasGlobalBlock: true,
        quietHours: null
      }
    );
    expect(result).toEqual({
      decision: "deny",
      reason: "blocked_by_global_policy"
    });
  });

  it("rejects invalid notificationType/channel pair", () => {
    const result = evaluate(
      {
        ...baseInput,
        notificationType: "marketing_sms",
        channel: "email"
      },
      {
        defaultEnabled: true,
        userEnabled: true,
        hasGlobalBlock: false,
        quietHours: null
      }
    );
    expect(result).toEqual({
      decision: "deny",
      reason: "invalid_type_channel_pair"
    });
  });
});

