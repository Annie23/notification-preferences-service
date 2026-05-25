import type { Channel, NotificationType } from "./types.js";

export const NotificationCatalog: Record<
  NotificationType,
  { channel: Channel; isTransactional: boolean }
> = {
  transactional_email: { channel: "email", isTransactional: true },
  marketing_email: { channel: "email", isTransactional: false },
  marketing_sms: { channel: "sms", isTransactional: false },
  transactional_push: { channel: "push", isTransactional: true },
  marketing_push: { channel: "push", isTransactional: false }
};

export function isValidTypeChannelPair(
  notificationType: NotificationType,
  channel: Channel
): boolean {
  return NotificationCatalog[notificationType].channel === channel;
}

