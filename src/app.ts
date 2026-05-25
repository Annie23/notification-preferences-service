import express from "express";
import pino from "pino";
import { ZodError } from "zod";
import { buildRoutes } from "./routes.js";
import { PreferencesRepository } from "./repositories/preferences-repository.js";
import { PreferencesService, type PreferencesServicePort } from "./services/preferences-service.js";
import { env } from "./config.js";

interface BuildAppOptions {
  service?: PreferencesServicePort;
  logger?: pino.Logger;
}

function hasStatusCode(error: unknown): error is { statusCode: number; message?: string } {
  return Boolean(
    error &&
      typeof error === "object" &&
      "statusCode" in error &&
      typeof (error as { statusCode: unknown }).statusCode === "number"
  );
}

function isJsonParseError(error: unknown): error is { status: number; type: string; message?: string } {
  return Boolean(
    error &&
      typeof error === "object" &&
      "status" in error &&
      (error as { status: unknown }).status === 400 &&
      "type" in error &&
      (error as { type: unknown }).type === "entity.parse.failed"
  );
}

export function buildApp(options: BuildAppOptions = {}) {
  const app = express();
  const logger = options.logger ?? pino({ level: env.LOG_LEVEL });

  app.use(express.json());
  app.use((req, res, next) => {
    const startedAt = Date.now();
    res.on("finish", () => {
      logger.info(
        {
          method: req.method,
          path: req.path,
          statusCode: res.statusCode,
          durationMs: Date.now() - startedAt
        },
        "http_request"
      );
    });
    next();
  });

  const service = options.service ?? new PreferencesService(new PreferencesRepository(), logger);

  app.use(buildRoutes(service));

  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if (isJsonParseError(err)) {
      res.status(400).json({ error: "invalid_json" });
      return;
    }

    if (err instanceof ZodError) {
      res.status(400).json({
        error: "validation_error",
        details: err.issues.map((issue) => ({ path: issue.path, message: issue.message }))
      });
      return;
    }

    if (hasStatusCode(err) && err.statusCode >= 400 && err.statusCode < 500) {
      res.status(err.statusCode).json({ error: err.message ?? "bad_request" });
      return;
    }

    logger.error({ err }, "unhandled_error");
    res.status(500).json({ error: "internal_error" });
  });

  return app;
}

