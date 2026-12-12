import { PrismaClient } from "@prisma/client";

export type Database = PrismaClient;

export function createDatabaseClient(
  options?: ConstructorParameters<typeof PrismaClient>[0],
): Database {
  return new PrismaClient(options);
}
