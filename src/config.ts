import dotenv from "dotenv";
import { z } from "zod";

dotenv.config();

const EnvSchema = z.object({
  PORT: z.coerce.number().default(3000),
  DATABASE_URL: z.string().min(1).default("postgres://root:@localhost:55432/notifications"),
  LOG_LEVEL: z.string().default("info")
});

export const env = EnvSchema.parse(process.env);

