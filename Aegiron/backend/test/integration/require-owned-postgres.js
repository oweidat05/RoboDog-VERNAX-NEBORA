import { verifyTestTarget } from "../support/owned-postgres.js";

// Imported before any integration fixture can write to PostgreSQL.
export const testPostgres = await verifyTestTarget();
