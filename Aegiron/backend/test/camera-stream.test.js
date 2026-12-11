import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { test } from "node:test";
import { createServer } from "node:http";
import { setImmediate as nextTurn } from "node:timers/promises";
import express from "express";
import { createCameraStreamRelay } from "../src/services/camera-stream-relay.js";

async function serve(handler) {
  const server = createServer(handler);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { url: `http://127.0.0.1:${server.address().port}`, server,
    close: () => new Promise((resolve) => { server.closeAllConnections(); server.close(resolve); }) };
}

class CameraViewer extends EventEmitter {
  headersSent = false;
  destroyed = false;
  writableEnded = false;
  destroyCount = 0;
  chunks = [];

  status() { return this; }
  set() { return this; }
  flushHeaders() { this.headersSent = true; }

  write(chunk) {
    this.chunks.push(Buffer.from(chunk).toString("latin1"));
    return !this.paused;
  }

  close() {
    this.destroyed = true;
    this.emit("close");
  }

  destroy() {
    this.destroyCount++;
    this.close();
  }

  end() {
    this.writableEnded = true;
    if (!this.paused) this.close();
  }
}

function cameraRelayFixture(t, options = {}) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const signals = [];
  const viewers = [];
  let push;
  let endSource;
  const relay = createCameraStreamRelay({
    ...options,
    fetcher: async (_url, { signal }) => {
      signals.push(signal);
      return {
        status: 200,
        headers: new Headers({ "content-type": "multipart/x-mixed-replace; boundary=frame" }),
        body: new ReadableStream({
          start(controller) {
            push = part => controller.enqueue(Buffer.from(part, "latin1"));
            endSource = () => controller.close();
            signal.addEventListener("abort", () => controller.error(new Error("Camera fixture aborted")), { once: true });
          },
        }),
      };
    },
  });
  t.after(() => {
    for (const viewer of viewers) {
      if (!viewer.destroyed) viewer.close();
    }
  });
  return {
    signals,
    push: part => push(part),
    endSource: () => endSource(),
    attach({ paused = false } = {}) {
      const viewer = new CameraViewer();
      viewer.paused = paused;
      viewers.push(viewer);
      relay.attach({ cameraId: "cam", url: "http://camera.fixture/stream" }, viewer);
      return viewer;
    },
  };
}

test("camera source validates IDs, robot ownership and explicit server configuration", async (t) => {
  let exists = true, queries = 0;
  const robotId = "00000000-0000-4000-8000-000000000001";
  const cameraId = "00000000-0000-4000-8000-000000000002";
  t.mock.module(new URL("../src/config/database.js", import.meta.url), {
    namedExports: { prisma: { camera: { findFirst: async (query) => {
      queries++; assert.deepEqual(query.where, { id: cameraId, robotId });
      return exists ? { id: cameraId, code: "CAM-1" } : null;
    } } } },
  });
  const { getCameraStreamSource } = await import("../src/services/camera-stream.service.js");
  const previous = process.env.CAMERA_STREAM_URLS;
  t.after(() => { if (previous === undefined) delete process.env.CAMERA_STREAM_URLS;
    else process.env.CAMERA_STREAM_URLS = previous; });
  await assert.rejects(getCameraStreamSource("invalid", cameraId), { status: 400 });
  assert.equal(queries, 0);
  exists = false;
  await assert.rejects(getCameraStreamSource(robotId, cameraId), { status: 404 });
  exists = true; process.env.CAMERA_STREAM_URLS = "{}";
  await assert.rejects(getCameraStreamSource(robotId, cameraId), { code: "CAMERA_STREAM_NOT_CONFIGURED" });
  for (const config of ["[]", "bad json", '{"CAM-1":"file:///secret"}', '{"CAM-1":"http://user:pass@localhost/"}']) {
    process.env.CAMERA_STREAM_URLS = config;
    await assert.rejects(getCameraStreamSource(robotId, cameraId), { code: "CAMERA_STREAM_CONFIGURATION" });
  }
  process.env.CAMERA_STREAM_URLS = '{"CAM-1":"http://127.0.0.1:8100/stream"}';
  assert.deepEqual(await getCameraStreamSource(robotId, cameraId), {
    cameraId, url: "http://127.0.0.1:8100/stream",
  });
});

test("real HTTP relay shares one upstream and releases it after all viewers disconnect", { timeout: 5000 }, async (t) => {
  let connections = 0;
  let upstreamClosed;
  const closed = new Promise((resolve) => { upstreamClosed = resolve; });
  const upstream = await serve((request, response) => {
    connections++;
    assert.equal(request.headers.cookie, undefined);
    response.writeHead(200, { "Content-Type": "multipart/x-mixed-replace; boundary=frame" });
    const timer = setInterval(() => response.write("\r\n--frame\r\nContent-Type: image/jpeg\r\nContent-Length: 4\r\n\r\n\xff\xd8\xff\xd9", "latin1"), 10);
    response.once("close", () => { clearInterval(timer); upstreamClosed(); });
  });
  t.after(upstream.close);
  const relay = createCameraStreamRelay();
  const app = express(); app.get("/stream", (_req, res) => relay.attach({ cameraId: "cam", url: upstream.url }, res));
  const proxy = await serve(app); t.after(proxy.close);
  const a = new AbortController(), b = new AbortController();
  t.after(() => { a.abort(); b.abort(); });
  const first = await fetch(proxy.url + "/stream", { signal: a.signal, headers: { Cookie: "private-session" } });
  const second = await fetch(proxy.url + "/stream", { signal: b.signal });
  assert.equal(first.status, 200);
  assert.equal(first.headers.get("cache-control"), "no-store");
  assert.equal(first.headers.get("content-type"), "multipart/x-mixed-replace; boundary=frame");
  const firstReader = first.body.getReader(), secondReader = second.body.getReader();
  assert.ok((await firstReader.read()).value.length > 0);
  assert.ok((await secondReader.read()).value.length > 0);
  assert.equal(connections, 1);
  a.abort(); b.abort();
  await closed;
});

test("a fast viewer keeps receiving while a slow viewer waits, and queued MJPEG bytes stay in order", async (t) => {
  const relay = cameraRelayFixture(t);
  const slow = relay.attach({ paused: true });
  const fast = relay.attach();
  const parts = ["--fr", "ame\r\nContent-Type: image/jpeg\r\n\r\n", "\xff\xd8\xff\xd9\r\n"];
  for (const part of parts) relay.push(part);
  await nextTurn();

  assert.deepEqual(fast.chunks, parts, "The fast viewer must receive the next camera bytes before drain.");
  assert.deepEqual(slow.chunks, [parts[0]]);
  assert.equal(relay.signals.length, 1);

  slow.emit("drain");
  await nextTurn();
  assert.equal(slow.chunks.join(""), parts.join(""));
  assert.equal(slow.listenerCount("drain"), 1, "A blocked flush must wait for the next drain.");

  relay.push("--frame");
  await nextTurn();
  assert.equal(fast.chunks.at(-1), "--frame");
  assert.equal(slow.chunks.join(""), parts.join(""));

  slow.paused = false;
  slow.emit("drain");
  assert.equal(slow.chunks.at(-1), "--frame");
  assert.equal(slow.listenerCount("drain"), 0);
  t.mock.timers.tick(5_000);
  assert.equal(slow.destroyed, false);
});

test("camera queue overflow disconnects only the lagging viewer", async (t) => {
  const relay = cameraRelayFixture(t, { maxQueuedBytes: 4 });
  const fast = relay.attach();
  const slow = relay.attach({ paused: true });
  relay.push("first");
  relay.push("ab");
  relay.push("cd");
  await nextTurn();
  assert.equal(slow.destroyed, false, "Exactly four queued bytes fit the limit.");

  relay.push("e");
  await nextTurn();
  assert.equal(slow.destroyCount, 1);
  assert.equal(slow.listenerCount("drain"), 0);
  assert.equal(slow.listenerCount("close"), 0);
  slow.emit("drain");
  assert.deepEqual(slow.chunks, ["first"]);
  assert.deepEqual(fast.chunks, ["first", "ab", "cd", "e"]);
  assert.equal(relay.signals[0].aborted, false);

  fast.close();
  assert.equal(relay.signals[0].aborted, true);
});

test("a viewer closing during drain releases its timer and a stalled peer times out independently", async (t) => {
  const relay = cameraRelayFixture(t, { drainMs: 100 });
  const fast = relay.attach();
  const closed = relay.attach({ paused: true });
  const stalled = relay.attach({ paused: true });
  relay.push("first");
  relay.push("queued");
  await nextTurn();

  closed.close();
  assert.equal(closed.listenerCount("drain"), 0);
  t.mock.timers.tick(99);
  assert.equal(stalled.destroyed, false);
  t.mock.timers.tick(1);
  assert.equal(stalled.destroyCount, 1);
  assert.equal(stalled.listenerCount("drain"), 0);
  assert.equal(closed.destroyCount, 0);
  assert.equal(fast.destroyed, false);
  assert.equal(relay.signals[0].aborted, false);

  relay.push("after");
  await nextTurn();
  assert.deepEqual(fast.chunks, ["first", "queued", "after"]);
  assert.deepEqual(stalled.chunks, ["first"]);
  assert.deepEqual(closed.chunks, ["first"]);
});

test("camera source closure clears queued data and a reconnect opens one fresh upstream", async (t) => {
  const relay = cameraRelayFixture(t);
  const slow = relay.attach({ paused: true });
  const fast = relay.attach();
  relay.push("first");
  relay.push("queued");
  await nextTurn();

  relay.endSource();
  await nextTurn();
  assert.equal(slow.destroyCount, 1);
  assert.equal(fast.destroyCount, 1);
  assert.equal(slow.listenerCount("drain"), 0);
  assert.equal(relay.signals[0].aborted, true);

  const reconnected = relay.attach();
  const secondViewer = relay.attach();
  relay.push("new source");
  await nextTurn();
  t.mock.timers.tick(5_000);
  assert.equal(slow.destroyCount, 1);
  assert.deepEqual(slow.chunks, ["first"]);
  assert.equal(relay.signals.length, 2);
  assert.deepEqual(reconnected.chunks, ["new source"]);
  assert.deepEqual(secondViewer.chunks, ["new source"]);
});

test("viewer lifetime ends gracefully and preserves the deadline for blocked writes", async (t) => {
  const relay = cameraRelayFixture(t, { viewerLifetimeMs: 50, drainMs: 100 });
  const fast = relay.attach();
  const recovering = relay.attach({ paused: true });
  const stalled = relay.attach({ paused: true });
  relay.push("first");
  relay.push("queued");
  await nextTurn();

  t.mock.timers.tick(50);
  assert.equal(fast.writableEnded, true);
  assert.equal(recovering.writableEnded, true, "Expiry must let accepted bytes finish.");
  assert.equal(stalled.writableEnded, true);
  assert.equal(recovering.destroyCount, 0);
  assert.equal(stalled.destroyCount, 0);
  assert.equal(relay.signals[0].aborted, true);

  recovering.close();
  t.mock.timers.tick(49);
  assert.equal(stalled.destroyCount, 0);
  t.mock.timers.tick(1);
  assert.equal(stalled.destroyCount, 1);
  assert.equal(recovering.destroyCount, 0);
  assert.equal(fast.destroyCount, 0);
  assert.deepEqual(recovering.chunks, ["first"]);
  assert.deepEqual(stalled.chunks, ["first"]);
});

test("relay rejects a non-MJPEG response and times out an idle source", { timeout: 5000 }, async (t) => {
  const wrong = await serve((_req, res) => { res.writeHead(200, { "Content-Type": "text/html" }); res.end("not video"); });
  t.after(wrong.close);
  const idle = await serve((_req, res) => { res.writeHead(200, { "Content-Type": "multipart/x-mixed-replace; boundary=frame" }); res.flushHeaders(); });
  t.after(idle.close);
  const relay = createCameraStreamRelay({ idleMs: 80 });
  const app = express();
  app.get("/wrong", (_req, res) => relay.attach({ cameraId: "wrong", url: wrong.url }, res));
  app.get("/idle", (_req, res) => relay.attach({ cameraId: "idle", url: idle.url }, res));
  const proxy = await serve(app); t.after(proxy.close);
  const result = await fetch(proxy.url + "/wrong");
  assert.equal(result.status, 502);
  assert.equal((await result.json()).error.code, "CAMERA_STREAM_UNAVAILABLE");
  const stream = await fetch(proxy.url + "/idle");
  await assert.rejects(stream.body.getReader().read());
});
