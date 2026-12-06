import pg from "pg";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../generated/prisma/client.ts";

// The monitor owns this small pool. Its deadlines do not change application queries.
export function createLocalHealthDatabase(connectionString, timeoutMs) {
  const pool = new pg.Pool({
    connectionString,
    max: 1,
    connectionTimeoutMillis: timeoutMs,
    query_timeout: timeoutMs,
    statement_timeout: timeoutMs,
    options: "-c timezone=UTC",
  });
  pool.on("connect", (client) => {
    // Connection-string parameters can override the driver's configured timeout.
    client.connectionParameters.query_timeout = timeoutMs;
    // Prisma's adapter uses promise-based queries. pg's read timeout alone
    // rejects the promise but can leave a non-pipelined query running. Destroy
    // this monitor-owned connection on that timeout so work cannot accumulate.
    const query = client.query.bind(client);
    client.query = (...arguments_) => {
      const result = query(...arguments_);
      if (!result?.catch) return result;
      return result.catch((error) => {
        if (error?.message === "Query read timeout") client.connection.stream.destroy();
        throw error;
      });
    };
  });
  // The adapter also handles pool errors after connection; never print credentials.
  pool.on("error", () => {});
  const adapter = new PrismaPg(pool);
  const prisma = new PrismaClient({ adapter });
  let closing;
  return {
    prisma,
    disconnect() {
      closing ??= (async () => {
        try { await prisma.$disconnect(); }
        finally { await pool.end(); }
      })();
      return closing;
    },
  };
}
