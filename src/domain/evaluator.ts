import { NotificationCatalog, isValidTypeChannelPair } from "./catalog.js";
import { isInQuietHours } from "./quiet-hours.js";
import type { EvaluateInput, EvaluationResult, QuietHours } from "./types.js";

export interface EvaluationContext {
  defaultEnabled: boolean;
  userEnabled: boolean | null;
  hasGlobalBlock: boolean;
  quietHours: QuietHours | null;
}


export function evaluate(input: EvaluateInput, ctx: EvaluationContext): EvaluationResult {
  if (!isValidTypeChannelPair(input.notificationType, input.channel)) {
    return { decision: "deny", reason: "invalid_type_channel_pair" };
  }

  if (ctx.hasGlobalBlock) {
    return { decision: "deny", reason: "blocked_by_global_policy" };
  }

  if (ctx.userEnabled === false) {
    return { decision: "deny", reason: "disabled_by_user_preference" };
  }

  if (ctx.userEnabled === null && !ctx.defaultEnabled) {
    return { decision: "deny", reason: "disabled_by_default_preference" };
  }

  const isTransactional = NotificationCatalog[input.notificationType].isTransactional;
  if (!isTransactional && ctx.quietHours && isInQuietHours(input.datetime, ctx.quietHours)) {
    return { decision: "deny", reason: "blocked_by_quiet_hours" };
  }

  return { decision: "allow", reason: "allowed" };
}

