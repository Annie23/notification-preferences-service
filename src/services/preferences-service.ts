import pino from "pino";
import { evaluate } from "../domain/evaluator.js";
import type {
  Channel,
  EvaluateInput,
  EvaluationResult,
  NotificationType,
  QuietHours,
  UpdatePreferencesInput,
  UserPreferencesView
} from "../domain/types.js";

export interface PreferencesRepositoryPort {
  withTransaction<T>(work: (repo: PreferencesRepositoryPort) => Promise<T>): Promise<T>;
  ensureUser(userId: string, region?: string, timezone?: string): Promise<void>;
  getDefaultEnabled(type: NotificationType, channel: Channel): Promise<boolean>;
  getUserEnabled(userId: string, type: NotificationType, channel: Channel): Promise<boolean | null>;
  isBlockedByGlobalPolicy(type: NotificationType, channel: Channel, region: string): Promise<boolean>;
  getQuietHours(userId: string): Promise<QuietHours | null>;
  upsertPreference(userId: string, type: NotificationType, channel: Channel, enabled: boolean): Promise<void>;
  upsertQuietHours(userId: string, quiet: QuietHours): Promise<void>;
  getAllEffectivePreferences(userId: string): Promise<UserPreferencesView["preferences"]>;
}

export interface PreferencesServicePort {
  getPreferences(userId: string): Promise<UserPreferencesView>;
  updatePreferences(userId: string, payload: UpdatePreferencesInput): Promise<UserPreferencesView>;
  evaluate(input: EvaluateInput): Promise<EvaluationResult>;
}

export class PreferencesService implements PreferencesServicePort {
  constructor(
    private readonly repo: PreferencesRepositoryPort,
    private readonly logger: pino.Logger
  ) {}

  async getPreferences(userId: string): Promise<UserPreferencesView> {
    await this.repo.ensureUser(userId);
    const quietHours = await this.repo.getQuietHours(userId);
    const preferences = await this.repo.getAllEffectivePreferences(userId);

    return { userId, preferences, quietHours };
  }

  async updatePreferences(userId: string, payload: UpdatePreferencesInput): Promise<UserPreferencesView> {
    return this.repo.withTransaction(async (txRepo) => {
      await txRepo.ensureUser(userId);

      const deduplicatedUpdates = new Map<string, NonNullable<UpdatePreferencesInput["updates"]>[number]>();
      for (const update of payload.updates ?? []) {
        deduplicatedUpdates.set(`${update.notificationType}:${update.channel}`, update);
      }

      for (const update of deduplicatedUpdates.values()) {
        const current = await txRepo.getUserEnabled(userId, update.notificationType, update.channel);
        if (current === update.enabled) {
          continue;
        }

        await txRepo.upsertPreference(userId, update.notificationType, update.channel, update.enabled);
        this.logger.info(
          {
            userId,
            notificationType: update.notificationType,
            channel: update.channel,
            enabled: update.enabled
          },
          "preference_changed"
        );
      }

      if (payload.quietHours) {
        const currentQuietHours = await txRepo.getQuietHours(userId);
        const hasQuietHoursChanged =
          !currentQuietHours ||
          currentQuietHours.startLocal !== payload.quietHours.startLocal ||
          currentQuietHours.endLocal !== payload.quietHours.endLocal ||
          currentQuietHours.timezone !== payload.quietHours.timezone;

        if (hasQuietHoursChanged) {
          await txRepo.upsertQuietHours(userId, payload.quietHours);
          this.logger.info({ userId, quietHours: payload.quietHours }, "quiet_hours_changed");
        }
      }

      const quietHours = await txRepo.getQuietHours(userId);
      const preferences = await txRepo.getAllEffectivePreferences(userId);
      return { userId, preferences, quietHours };
    });
  }

  async evaluate(input: EvaluateInput): Promise<EvaluationResult> {
    await this.repo.ensureUser(input.userId, input.region);

    const [defaultEnabled, userEnabled, hasGlobalBlock, quietHours] = await Promise.all([
      this.repo.getDefaultEnabled(input.notificationType, input.channel),
      this.repo.getUserEnabled(input.userId, input.notificationType, input.channel),
      this.repo.isBlockedByGlobalPolicy(input.notificationType, input.channel, input.region),
      this.repo.getQuietHours(input.userId)
    ]);

    const result = evaluate(input, {
      defaultEnabled,
      userEnabled,
      hasGlobalBlock,
      quietHours
    });

    this.logger.info({ input, result }, "delivery_evaluated");
    return result;
  }
}

