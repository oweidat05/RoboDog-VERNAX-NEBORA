import http from "node:http";
import https from "node:https";
import { performance } from "node:perf_hooks";
import pg from "pg";

const MAX_HEALTH_RESPONSE_BYTES = 16 * 1024;
const POSTGRES_INTEGER_MAX = 2_147_483_647;

class ProbeFailure extends Error {
  constructor(reason) {
    super(reason);
    this.reason = reason;
  }
}

function failedProbe(reason) {
  return {
    state: "offline",
    lastHeartbeatAt: null,
    latencyMs: null,
    uptimeSeconds: null,
    failureReason: reason,
  };
}

function failureReason(error, fallback) {
  if (error instanceof ProbeFailure) {
    return error.reason;
  }
  // Inspect the error only to classify it; never expose its text or connection URL.
  if (error?.code === "ETIMEDOUT" || /timeout|timed out/i.test(error?.message ?? "")) {
    return "timeout";
  }
  return fallback;
}

function successfulProbe({ startedAt, performanceNow, now, uptimeSeconds, slowAfterMs }) {
  const latencyMs = Math.max(0, Math.round(performanceNow() - startedAt));
  const uptime = Math.floor(Number(uptimeSeconds));
  if (!Number.isSafeInteger(latencyMs) || latencyMs > POSTGRES_INTEGER_MAX ||
      !Number.isSafeInteger(uptime) || uptime < 0 || uptime > POSTGRES_INTEGER_MAX) {
    throw new ProbeFailure("invalid-response");
  }
  return {
    state: latencyMs >= slowAfterMs ? "degraded" : "online",
    lastHeartbeatAt: new Date(now()).toISOString(),
    latencyMs,
    uptimeSeconds: uptime,
  };
}

/** A deadline covers connection, headers, and the complete bounded JSON body. */
export function createHttpHealthProbe({
  healthUrl,
  timeoutMs = 2_000,
  slowAfterMs = 500,
  requestFn,
  performanceNow = () => performance.now(),
  now = () => new Date(),
  uptime = () => process.uptime(),
} = {}) {
  return async function probeBackend() {
    const startedAt = performanceNow();
    try {
      await new Promise((resolve, reject) => {
        let request;
        let settled = false;
        const complete = (error) => {
          if (settled) return;
          settled = true;
          clearTimeout(deadline);
          if (error) {
            request?.destroy();
            reject(error);
          } else {
            resolve();
          }
        };
        const deadline = setTimeout(() => complete(new ProbeFailure("timeout")), timeoutMs);
        try {
          const url = new URL(healthUrl);
          if (url.protocol !== "http:" && url.protocol !== "https:") {
            throw new ProbeFailure("http-error");
          }
          const requestHealth = requestFn ?? (url.protocol === "https:" ? https.request : http.request);
          request = requestHealth(url, { method: "GET", agent: false }, (response) => {
            if (response.statusCode !== 200) {
              complete(new ProbeFailure("http-response"));
              response.destroy();
              return;
            }
            const chunks = [];
            let byteCount = 0;
            response.on("data", (chunk) => {
              byteCount += chunk.length;
              if (byteCount > MAX_HEALTH_RESPONSE_BYTES) {
                complete(new ProbeFailure("http-response"));
                response.destroy();
                return;
              }
              chunks.push(chunk);
            });
            response.on("error", (error) => complete(error));
            response.on("aborted", () => complete(new ProbeFailure("http-error")));
            response.on("end", () => {
              if (settled) return;
              try {
                const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
                if (body?.status !== "ok" || body?.service !== "aegiron-backend") {
                  throw new ProbeFailure("http-response");
                }
                complete();
              } catch {
                complete(new ProbeFailure("http-response"));
              }
            });
          });
          request.on("error", (error) => complete(error));
          request.end();
        } catch (error) {
          complete(error);
        }
      });
      return successfulProbe({ startedAt, performanceNow, now, uptimeSeconds: uptime(), slowAfterMs });
    } catch (error) {
      return failedProbe(failureReason(error, "http-error"));
    }
  };
}

function forceCloseClient(client) {
  try {
    client?.connection?.stream?.destroy();
  } catch {
    // Cleanup failures must not expose connection details or escape the monitor.
  }
}

async function closeClient(client, timeoutMs) {
  let deadline;
  try {
    await Promise.race([
      Promise.resolve(client.end()).catch(() => forceCloseClient(client)),
      new Promise((resolve) => {
        deadline = setTimeout(() => {
          forceCloseClient(client);
          resolve();
        }, Math.min(timeoutMs, 100));
      }),
    ]);
  } catch {
    forceCloseClient(client);
  } finally {
    clearTimeout(deadline);
  }
}

export function createDatabaseHealthProbe({
  connectionString,
  timeoutMs = 2_000,
  slowAfterMs = 500,
  ClientClass = pg.Client,
  performanceNow = () => performance.now(),
  now = () => new Date(),
} = {}) {
  return async function probeDatabase() {
    const startedAt = performanceNow();
    let client;
    let deadline;
    let expired = false;
    try {
      client = new ClientClass({
        connectionString,
        connectionTimeoutMillis: timeoutMs,
        query_timeout: timeoutMs,
        statement_timeout: timeoutMs,
      });
      // pg URL parameters otherwise override these settings in its constructor.
      if (client.connectionParameters) {
        client.connectionParameters.query_timeout = timeoutMs;
        client.connectionParameters.statement_timeout = timeoutMs;
      }
      const clientError = new Promise((_resolve, reject) => {
        // An idle pg client emits errors; always install a handler to avoid a crash.
        client.on?.("error", reject);
      });
      const timeout = new Promise((_resolve, reject) => {
        deadline = setTimeout(() => {
          expired = true;
          forceCloseClient(client);
          reject(new ProbeFailure("timeout"));
        }, timeoutMs);
      });
      const result = await Promise.race([
        (async () => {
          await client.connect();
          if (expired) throw new ProbeFailure("timeout");
          return client.query({
            text: "SELECT 1 AS ok, EXTRACT(EPOCH FROM (clock_timestamp() - pg_postmaster_start_time())) AS uptime_seconds",
            query_timeout: timeoutMs,
          });
        })(),
        timeout,
        clientError,
      ]);
      const row = result?.rows?.[0];
      if (Number(row?.ok) !== 1 || row?.uptime_seconds === null || row?.uptime_seconds === undefined) {
        throw new ProbeFailure("database-response");
      }
      return successfulProbe({ startedAt, performanceNow, now, uptimeSeconds: row.uptime_seconds, slowAfterMs });
    } catch (error) {
      return failedProbe(failureReason(error, "database-error"));
    } finally {
      clearTimeout(deadline);
      if (client) await closeClient(client, timeoutMs);
    }
  };
}
