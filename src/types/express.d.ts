import type { SyncAccount, SyncDevice } from "@prisma/client";

declare global {
  namespace Express {
    interface Request {
      syncAuth?: {
        account: SyncAccount;
        device?: SyncDevice;
      };
    }
  }
}

export {};
