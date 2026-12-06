import "dotenv/config";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, open, readFile, unlink, writeFile, appendFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { MANAGED_LOCAL_SUBSYSTEM_CODES } from "../services/local-health-monitor.js";

// Development-only local producer. Nothing is started by server.js or db:seed.
const workspaceKey = createHash("sha256").update(import.meta.url).digest("hex").slice(0, 16);
const stateDirectory = join(tmpdir(), `aegiron-sensor-demo-${workspaceKey}`);
const lockPath = join(stateDirectory, "run.json");
const stopPath = join(stateDirectory, "stop.request");
const args = process.argv.slice(2);
const round = (value, places = 2) => Number(value.toFixed(places));

async function removeIfPresent(path) {
  try { await unlink(path); } catch (error) { if (error.code !== "ENOENT") throw error; }
}

async function readRun() {
  try { return JSON.parse(await readFile(lockPath, "utf8")); }
  catch (error) { if (error.code === "ENOENT") return null; throw error; }
}

async function run() {
  await mkdir(stateDirectory, { recursive: true });
  if (args.length === 1 && args[0] === "--stop") {
    const active = await readRun();
    if (!active) { console.log("No local sensor demo is running."); return; }
    await writeFile(stopPath, active.runId, "utf8");
    console.log("Stop requested. The demo checks this between writes (normally within 5 seconds).");
    return;
  }

  if (args.some(arg => arg !== "--once" && !/^--minutes=\d+$/.test(arg))) {
    throw new Error("Usage: npm run demo:sensors -- [--once] [--minutes=1..60]");
  }
  const minutes = Number(args.find(arg => arg.startsWith("--minutes="))?.split("=")[1] ?? 30);
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 60) {
    throw new Error("Demo duration must be between 1 and 60 minutes.");
  }
  const databaseUrl = new URL(process.env.DATABASE_URL ?? "");
  if (process.env.NODE_ENV === "production" ||
      !["localhost", "127.0.0.1", "[::1]"].includes(databaseUrl.hostname) ||
      decodeURIComponent(databaseUrl.pathname) !== "/aegiron_dev") {
    throw new Error("This demo only runs against local aegiron_dev outside production.");
  }

  const active = await readRun();
  if (active) {
    try {
      process.kill(active.pid, 0);
    } catch (error) {
      if (error.code !== "ESRCH") throw error;
      await removeIfPresent(lockPath);
    }
    if (await readRun()) throw new Error("A demo is already running. Use npm run demo:stop first.");
  }
  const runId = `demo-${randomUUID()}`;
  const ledgerPath = join(stateDirectory, `${runId}.jsonl`);
  const lock = await open(lockPath, "wx");
  let prisma;
  let stopped = false;
  const stop = () => { stopped = true; };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  try {
    await lock.writeFile(JSON.stringify({ pid: process.pid, runId, ledgerPath }));
    await lock.close();
    await removeIfPresent(stopPath);
    ({ prisma } = await import("../config/database.js"));
    const { createRobotTelemetrySample } = await import("../services/telemetry.service.js");
    const { createRobotSystemStatusSnapshot } = await import("../services/system-status.service.js");
    const robot = await prisma.robot.findUnique({ where: { code: "AEGIRON-01" } });
    if (!robot) throw new Error("AEGIRON-01 must already exist. This script does not seed robots or users.");
    const subsystems = await prisma.subsystem.findMany({
      where: {
        isActive: true,
        code: { notIn: [...MANAGED_LOCAL_SUBSYSTEM_CODES] },
        OR: [{ robotId: robot.id }, { robotId: null }],
      },
      select: { code: true },
    });
    if (!subsystems.length) throw new Error("No active subsystems are configured.");

    const startedAt = Date.now();
    const endsAt = startedAt + minutes * 60_000;
    console.log(`[DEMO] Synthetic readings for ${robot.code}; every 5 seconds; ${minutes} minutes maximum.`);
    console.log(`[DEMO] These values and health states are NOT hardware measurements. Ledger: ${ledgerPath}`);
    console.log("[DEMO] Stop with Ctrl+C or npm run demo:stop. Stored demo history is retained.");
    console.log("[DEMO] Backend/database health is excluded; the server checks these services itself.");
    let tick = 0;
    while (!stopped && Date.now() < endsAt) {
      try { if ((await readFile(stopPath, "utf8")) === runId) break; }
      catch (error) { if (error.code !== "ENOENT") throw error; }
      const observedAt = new Date().toISOString();
      const elapsedSeconds = Math.floor((Date.now() - startedAt) / 1000);
      const wave = Math.sin(tick / 6);
      const aiDegraded = tick % 24 >= 16 && tick % 24 < 20;
      const messages = [
        { source: "esp32", data: {
          distanceSensors: {
            frontCm: round(72 + 25 * wave), leftCm: round(114 + 8 * Math.cos(tick / 5)),
            rightCm: round(96 + 12 * Math.sin(tick / 7)), rearCm: 128,
          },
          robotBattery: { percentage: round(83.5 - elapsedSeconds / 1200), voltageV: round(12.41 + wave * 0.03, 3) },
          controllerBattery: { percentage: 74, voltageV: 4.06 },
          orientation: { rollDeg: round(wave * 7.25), pitchDeg: round(Math.cos(tick / 8) * 3.5), yawDeg: round((142 + tick) % 360) },
          communication: { qualityPercentage: round(92 + wave * 3) },
        } },
        { source: "slam-laptop", data: { gps: {
          latitude: round(31.953949 + wave * 0.00003, 6), longitude: round(35.910635 + Math.cos(tick / 6) * 0.00003, 6),
          altitudeM: 760.5, satelliteCount: 9,
        } } },
        { source: "ai-worker", data: { ai: { inferenceLoadPercentage: aiDegraded ? 88 : round(47 + wave * 10) } } },
      ];
      const sampleIds = [];
      for (const message of messages) {
        const result = await createRobotTelemetrySample(robot.id, {
          ...message, messageId: `${runId}-${message.source}-${tick}`, observedAt,
        });
        sampleIds.push(result.telemetry.id);
        await appendFile(ledgerPath, JSON.stringify({ kind: "telemetry", id: result.telemetry.id, runId }) + "\n");
      }
      const result = await createRobotSystemStatusSnapshot(robot.id, {
        checkedAt: observedAt,
        subsystems: subsystems.map(({ code }) => ({
          code, state: code === "ai-worker" && aiDegraded ? "degraded" : "online",
          lastHeartbeatAt: observedAt, latencyMs: 18 + tick % 12, uptimeSeconds: elapsedSeconds,
        })),
      });
      await appendFile(ledgerPath, JSON.stringify({ kind: "snapshot", id: result.snapshot.id, runId }) + "\n");
      // Only events belonging to the snapshot just created by this demo are labelled.
      const events = await prisma.systemEvent.findMany({ where: { monitorRunId: result.snapshot.id } });
      for (const event of events) {
        await prisma.systemEvent.update({ where: { id: event.id }, data: {
          title: `[DEMO] ${event.title}`.slice(0, 150),
          description: `Synthetic local demo ${runId}. ${event.description}`.slice(0, 500),
        } });
      }
      if (tick === 0 || tick % 12 === 0) {
        console.log(`[DEMO] tick=${tick} samples=${sampleIds.join(",")} snapshot=${result.snapshot.id} subsystems=${subsystems.length}`);
      }
      tick += 1;
      if (args.includes("--once")) break;
      await delay(5000);
    }
    console.log(`[DEMO] Finished after ${tick} batches. Readings expire normally after 60 seconds. Ledger: ${ledgerPath}`);
  } finally {
    process.off("SIGINT", stop);
    process.off("SIGTERM", stop);
    await lock.close();
    if (prisma) await prisma.$disconnect();
    await removeIfPresent(lockPath);
    await removeIfPresent(stopPath);
  }
}

run().catch(error => {
  console.error("Sensor demo failed:", error.message);
  process.exitCode = 1;
});
