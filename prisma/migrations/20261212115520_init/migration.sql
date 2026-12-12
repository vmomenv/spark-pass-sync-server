-- CreateTable
CREATE TABLE "sync_accounts" (
    "id" UUID NOT NULL,
    "spark_sub" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sync_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sync_devices" (
    "id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "platform" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL,
    "last_seen_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revoked_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sync_devices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sync_records" (
    "account_id" UUID NOT NULL,
    "module" TEXT NOT NULL,
    "revision" BIGINT NOT NULL DEFAULT 0,
    "ciphertext" BYTEA NOT NULL,
    "nonce" BYTEA NOT NULL,
    "dek_version" INTEGER NOT NULL DEFAULT 1,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "sync_records_pkey" PRIMARY KEY ("account_id","module")
);

-- CreateTable
CREATE TABLE "sync_account_keys" (
    "account_id" UUID NOT NULL,
    "wrapped_dek" BYTEA NOT NULL,
    "wrap_nonce" BYTEA NOT NULL,
    "master_key_version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sync_account_keys_pkey" PRIMARY KEY ("account_id")
);

-- CreateTable
CREATE TABLE "sync_audit_logs" (
    "id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "device_id" UUID,
    "action" TEXT NOT NULL,
    "module" TEXT,
    "metadata" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sync_audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "sync_accounts_spark_sub_key" ON "sync_accounts"("spark_sub");

-- CreateIndex
CREATE UNIQUE INDEX "sync_devices_token_hash_key" ON "sync_devices"("token_hash");

-- CreateIndex
CREATE INDEX "sync_devices_account_id_idx" ON "sync_devices"("account_id");

-- CreateIndex
CREATE INDEX "sync_audit_logs_account_id_created_at_idx" ON "sync_audit_logs"("account_id", "created_at");

-- AddForeignKey
ALTER TABLE "sync_devices" ADD CONSTRAINT "sync_devices_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "sync_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sync_records" ADD CONSTRAINT "sync_records_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "sync_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sync_account_keys" ADD CONSTRAINT "sync_account_keys_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "sync_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sync_audit_logs" ADD CONSTRAINT "sync_audit_logs_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "sync_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sync_audit_logs" ADD CONSTRAINT "sync_audit_logs_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "sync_devices"("id") ON DELETE SET NULL ON UPDATE CASCADE;
