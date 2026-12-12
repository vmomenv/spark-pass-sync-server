import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  SYNC_PORT: z.coerce.number().int().min(1).max(65535).default(4200),
  DATABASE_URL: z.url(),
  REDIS_URL: z.url(),
  SPARK_PASS_ISSUER: z.url(),
  SPARK_PASS_INTROSPECTION_CLIENT_ID: z.string().min(1),
  SPARK_PASS_INTROSPECTION_CLIENT_SECRET: z.string().min(16),
  SPARK_PASS_TOKEN_CLIENT_ID: z.string().default("deepin-sync"),
  SYNC_MASTER_KEY: z.string().regex(/^[0-9a-f]{64}$/),
  SYNC_MASTER_KEY_VERSION: z.coerce.number().int().min(1).default(1),
  SYNC_DEVICE_TOKEN_PEPPER: z.string().min(32),
});

export type AppConfig = Readonly<z.infer<typeof envSchema>>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  return envSchema.parse(env);
}
