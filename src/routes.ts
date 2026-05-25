import { Router, type RequestHandler } from "express";
import { DateTime } from "luxon";
import { z } from "zod";
import { isValidTypeChannelPair } from "./domain/catalog.js";
import { isValidLocalTime } from "./domain/quiet-hours.js";
import { CHANNELS, NOTIFICATION_TYPES } from "./domain/types.js";
import type { PreferencesServicePort } from "./services/preferences-service.js";

export const updateSchema = z
  .object({
    updates: z
      .array(
        z.object({
          notificationType: z.enum(NOTIFICATION_TYPES),
          channel: z.enum(CHANNELS),
          enabled: z.boolean()
        })
      )
      .optional(),
    quietHours: z
      .object({
        startLocal: z.string().regex(/^\d{2}:\d{2}$/),
        endLocal: z.string().regex(/^\d{2}:\d{2}$/),
        timezone: z.string().min(1)
      })
      .optional()
  })
  .superRefine((value, ctx) => {
    if ((value.updates?.length ?? 0) === 0 && !value.quietHours) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "empty_update_payload",
        path: []
      });
    }

    for (const [index, item] of (value.updates ?? []).entries()) {
      if (!isValidTypeChannelPair(item.notificationType, item.channel)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "invalid_type_channel_pair",
          path: ["updates", index]
        });
      }
    }

    if (value.quietHours) {
      if (!isValidLocalTime(value.quietHours.startLocal)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "invalid_quiet_hours_start",
          path: ["quietHours", "startLocal"]
        });
      }

      if (!isValidLocalTime(value.quietHours.endLocal)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "invalid_quiet_hours_end",
          path: ["quietHours", "endLocal"]
        });
      }

      if (!DateTime.now().setZone(value.quietHours.timezone).isValid) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "invalid_quiet_hours_timezone",
          path: ["quietHours", "timezone"]
        });
      }
    }
  });

export const evaluateSchema = z
  .object({
    userId: z.string().min(1),
    notificationType: z.enum(NOTIFICATION_TYPES),
    channel: z.enum(CHANNELS),
    region: z.string().min(1),
    datetime: z.string().datetime()
  })
  .superRefine((value, ctx) => {
    if (!isValidTypeChannelPair(value.notificationType, value.channel)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "invalid_type_channel_pair",
        path: ["channel"]
      });
    }
  });


function handleAsync(handler: RequestHandler): RequestHandler {
  return (req, res, next) => {
    Promise.resolve(handler(req, res, next)).catch(next);
  };
}

const openApiSpec = {
  openapi: "3.0.3",
  info: {
    title: "Notification Preferences Service API",
    version: "1.0.0"
  },
  paths: {
    "/health": {
      get: {
        summary: "Health check",
        responses: {
          "200": {
            description: "Service is healthy"
          }
        }
      }
    },
    "/users/{id}/preferences": {
      get: {
        summary: "Get user preferences",
        parameters: [
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "string" }
          }
        ],
        responses: {
          "200": {
            description: "Current effective user preferences"
          }
        }
      },
      post: {
        summary: "Update user preferences",
        parameters: [
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "string" }
          }
        ],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  updates: {
                    type: "array",
                    items: {
                      type: "object",
                      required: ["notificationType", "channel", "enabled"],
                      properties: {
                        notificationType: {
                          type: "string",
                          enum: [...NOTIFICATION_TYPES]
                        },
                        channel: {
                          type: "string",
                          enum: [...CHANNELS]
                        },
                        enabled: { type: "boolean" }
                      }
                    }
                  },
                  quietHours: {
                    type: "object",
                    required: ["startLocal", "endLocal", "timezone"],
                    properties: {
                      startLocal: { type: "string", example: "22:00" },
                      endLocal: { type: "string", example: "08:00" },
                      timezone: { type: "string", example: "Europe/Berlin" }
                    }
                  }
                }
              }
            }
          }
        },
        responses: {
          "200": {
            description: "Updated effective user preferences"
          }
        }
      }
    },
    "/evaluate": {
      post: {
        summary: "Evaluate delivery for a notification attempt",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["userId", "notificationType", "channel", "region", "datetime"],
                properties: {
                  userId: { type: "string" },
                  notificationType: {
                    type: "string",
                    enum: [...NOTIFICATION_TYPES]
                  },
                  channel: {
                    type: "string",
                    enum: [...CHANNELS]
                  },
                  region: { type: "string", example: "EU" },
                  datetime: { type: "string", format: "date-time" }
                }
              }
            }
          }
        },
        responses: {
          "200": {
            description: "Decision and reason",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["decision", "reason"],
                  properties: {
                    decision: { type: "string", enum: ["allow", "deny"] },
                    reason: { type: "string" }
                  }
                }
              }
            }
          }
        }
      }
    }
  }
} as const;

export function buildRoutes(service: PreferencesServicePort) {
  const router = Router();

  router.get("/health", (_, res) => res.json({ ok: true }));

  router.get("/openapi.json", (_, res) => {
    res.json(openApiSpec);
  });

  router.get("/docs", (_, res) => {
    res.type("html").send(`<!doctype html>
<html>
  <head><meta charset="utf-8" /><title>Notification Preferences API Docs</title></head>
  <body style="font-family: sans-serif; margin: 2rem;">
    <h1>Notification Preferences API</h1>
    <p>OpenAPI spec is available at <a href="/openapi.json">/openapi.json</a>.</p>
    <p>Use this endpoint with your preferred API client (Swagger UI, Postman, Insomnia).</p>
  </body>
</html>`);
  });

  router.get("/users/:id/preferences", handleAsync(async (req, res) => {
    const data = await service.getPreferences(req.params.id);
    res.json(data);
  }));

  router.post("/users/:id/preferences", handleAsync(async (req, res) => {
    const body = updateSchema.parse(req.body);
    const data = await service.updatePreferences(req.params.id, body);
    res.json(data);
  }));

  router.post("/evaluate", handleAsync(async (req, res) => {
    const body = evaluateSchema.parse(req.body);
    const data = await service.evaluate(body);
    res.json(data);
  }));

  return router;
}

