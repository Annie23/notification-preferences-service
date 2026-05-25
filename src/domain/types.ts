export const CHANNELS = ["email", "sms", "push"] as const;
export type Channel = (typeof CHANNELS)[number];

export const NOTIFICATION_TYPES = [
  "transactional_email",
  "marketing_email",
  "marketing_sms",
  "transactional_push",
  "marketing_push"
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export type DecisionReason =
  | "allowed"
  | "blocked_by_global_policy"
  | "disabled_by_user_preference"
  | "disabled_by_default_preference"
  | "blocked_by_quiet_hours"
  | "invalid_type_channel_pair";

export type Decision = "allow" | "deny";

export interface EvaluationResult {
  decision: Decision;
  reason: DecisionReason;
}

export interface EvaluateInput {
  userId: string;
  notificationType: NotificationType;
  channel: Channel;
  region: string;
  datetime: string;
}

export interface QuietHours {
  startLocal: string;
  endLocal: string;
  timezone: string;
}

export interface PreferenceUpdate {
  notificationType: NotificationType;
  channel: Channel;
  enabled: boolean;
}

export interface UpdatePreferencesInput {
  updates?: PreferenceUpdate[];
  quietHours?: QuietHours;
}

export interface EffectivePreference {
  notificationType: NotificationType;
  channel: Channel;
  enabled: boolean;
}

export interface UserPreferencesView {
  userId: string;
  preferences: EffectivePreference[];
  quietHours: QuietHours | null;
}

