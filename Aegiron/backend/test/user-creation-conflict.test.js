import assert from "node:assert/strict";
import { mock, test } from "node:test";

let fixture;
mock.module(new URL("../src/config/database.js", import.meta.url), {
  namedExports: { prisma: { user: {
    findUnique: (query) => fixture.findUnique(query),
    create: (query) => fixture.create(query),
  } } },
});
mock.module(new URL("../src/utils/password.js", import.meta.url), {
  namedExports: {
    generateTemporaryPassword: () => "SyntheticTemporary123!",
    hashPassword: async () => "synthetic-hash",
    verifyPassword: async () => false,
  },
});
const { createUser } = await import("../src/services/auth.service.js");
const { createUser: controller } = await import("../src/controllers/auth.controller.js");
const input = { username: "  SAME_User  ", displayName: "Example", role: "viewer" };
const taken = (error) => error.status === 409 && error.code === "USERNAME_TAKEN";

test("existing username and supported username-constraint metadata forms share a safe 409", async () => {
  fixture = { findUnique: async () => ({ id: "existing" }) };
  await assert.rejects(createUser(input), taken);
  for (const meta of [
    { target: ["username"] },
    { driverAdapterError: { cause: { constraint: { fields: ["username"] } } } },
    { driverAdapterError: { cause: { constraint: { index: "users_username_key" } } } },
  ]) {
    fixture = { findUnique: async () => null,
      create: async () => { throw Object.assign(new Error("private database detail"), { code: "P2002", meta }); } };
    await assert.rejects(createUser(input), taken);
  }
});

test("unrelated database failures including other unique constraints are preserved", async () => {
  for (const failure of [new Error("database unavailable"),
    Object.assign(new Error("email conflict"), { code: "P2002", meta: { target: ["email"] } }),
    Object.assign(new Error("adapter email conflict"), { code: "P2002", meta: {
      driverAdapterError: { cause: { constraint: { index: "users_email_key" } } },
    } }),
    Object.assign(new Error("unknown constraint"), { code: "P2002" })]) {
    fixture = { findUnique: async () => null, create: async () => { throw failure; } };
    await assert.rejects(createUser(input), (error) => error === failure);
  }
});

test("three competing normalized usernames persist one account and return two conflicts", async () => {
  let arrivals = 0; let release;
  const ready = new Promise((resolve) => { release = resolve; });
  const rows = new Map();
  fixture = {
    async findUnique() { if (++arrivals === 3) release(); await ready; return null; },
    async create({ data }) {
      if (rows.has(data.username)) throw Object.assign(new Error("duplicate"), {
        code: "P2002", meta: { target: ["username"] },
      });
      const row = { id: "created", ...data }; rows.set(data.username, row); return row;
    },
  };
  const results = await Promise.allSettled([" SAME_USER ", "same_user", "Same_User"].map(
    (username) => createUser({ ...input, username })));
  assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
  assert.equal(results.filter((result) => result.status === "rejected" && taken(result.reason)).length, 2);
  assert.equal(rows.size, 1);
  assert.ok(rows.has("same_user"));
});

test("creation controller exposes only the stable username conflict message", async () => {
  fixture = { findUnique: async () => ({ id: "existing" }) };
  const response = { status(value) { this.statusCode = value; return this; },
    json(value) { this.body = value; return this; } };
  let forwarded;
  await controller({ body: input }, response, (error) => { forwarded = error; });
  assert.equal(forwarded, undefined);
  assert.equal(response.statusCode, 409);
  assert.deepEqual(response.body, { error: { code: "USERNAME_TAKEN", message: "Username is already taken." } });
});

test("email uniqueness races use their own stable 409 without changing unrelated failures", async () => {
  const emailInput = { ...input, email: "  FIXTURE@EXAMPLE.TEST " };
  for (const meta of [
    { target: ["email"] }, { target: "users_email_key" },
    { driverAdapterError: { cause: { constraint: { fields: ["email"] } } } },
    { driverAdapterError: { cause: { constraint: { index: "users_email_key" } } } },
  ]) {
    fixture = { findUnique: async () => null,
      create: async () => { throw Object.assign(new Error("private email index detail"), { code: "P2002", meta }); } };
    await assert.rejects(createUser(emailInput), { status: 409, code: "EMAIL_TAKEN" });
  }
  fixture = { findUnique: async ({ where }) => where.email ? { id: "existing-email" } : null };
  await assert.rejects(createUser(emailInput), { status: 409, code: "EMAIL_TAKEN" });
  const response = { status(value) { this.statusCode = value; return this; }, json(value) { this.body = value; return this; } };
  await controller({ body: emailInput }, response, (error) => { throw error; });
  assert.equal(response.statusCode, 409);
  assert.deepEqual(response.body, { error: { code: "EMAIL_TAKEN", message: "Email is already taken." } });
});
