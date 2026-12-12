import { z } from "zod";

const baseSchema = z.object({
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
  SYNC_OLD_MASTER_KEY: z.string().regex(/^[0-9a-f]{64}$/).optional(),
  SYNC_OLD_MASTER_KEY_VERSION: z.coerce.number().int().min(1).optional(),
  SYNC_DEVICE_TOKEN_PEPPER: z.string().min(32),
});

const envSchema = baseSchema.superRefine((value, ctx) => {
  if (value.NODE_ENV === "production" && !value.SPARK_PASS_ISSUER.startsWith("https://")) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["SPARK_PASS_ISSUER"],
      message: "SPARK_PASS_ISSUER must use HTTPS in production.",
    });
  }
});

export type AppConfig = Readonly<z.infer<typeof envSchema>>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  return envSchema.parse(env);
}
