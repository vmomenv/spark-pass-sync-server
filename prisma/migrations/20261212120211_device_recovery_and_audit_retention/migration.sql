-- DropForeignKey
ALTER TABLE "sync_audit_logs" DROP CONSTRAINT "sync_audit_logs_account_id_fkey";

-- AlterTable
ALTER TABLE "sync_accounts" ADD COLUMN     "recovery_code_hash" TEXT,
ADD COLUMN     "recovery_code_issued_at" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "sync_audit_logs" ALTER COLUMN "account_id" DROP NOT NULL;

-- AddForeignKey
ALTER TABLE "sync_audit_logs" ADD CONSTRAINT "sync_audit_logs_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "sync_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
