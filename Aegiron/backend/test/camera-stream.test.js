import assert from "node:assert/strict";
import { test } from "node:test";
import { createServer } from "node:http";
import express from "express";
import { createCameraStreamRelay } from "../src/services/camera-stream-relay.js";

async function serve(handler) {
  const server = createServer(handler);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { url: `http://127.0.0.1:${server.address().port}`, server,
    close: () => new Promise((resolve) => { server.closeAllConnections(); server.close(resolve); }) };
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
