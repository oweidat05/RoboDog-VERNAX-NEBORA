const installAuthRequest = require("./support/auth-request.cjs");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const vm = require("node:vm");

const source = readFileSync(join(__dirname, "../assets/js/pages/user-management.js"), "utf8");

function element(tagName) {
  return {
    tagName, children: [], className: "", colSpan: 0, textContent: "",
    replaceChildren(...children) { this.children = children; },
    appendChild(child) { this.children.push(child); return child; },
    set innerHTML(value) { this.html = value; this.children = []; },
  };
}

function listFixture(response) {
  const table = element("tbody");
  const context = vm.createContext({
    console,
    document: {
      addEventListener() {},
      getElementById(id) { return id === "users-table-body" ? table : null; },
      createElement: element,
    },
    window: {},
    fetch: async () => response,
  });
  installAuthRequest(context);
  vm.runInContext(source, context);
  return { table, load: () => context.loadUsersList("127.0.0.1") };
}

test("user-list API errors render literal text in the existing table cell", async (t) => {
  for (const message of ["Unavailable", "<", ">", "&", "\"quoted\" 'text'",
    '<img src=x onerror="alert(1)">', "<script>window.injected=true</script>"]) {
    await t.test(message, async () => {
      const h = listFixture({ ok: false, status: 500, statusText: "Server error",
        json: async () => ({ error: { message } }) });
      await h.load();
      assert.equal(h.table.children.length, 1);
      const row = h.table.children[0];
      assert.equal(row.tagName, "tr");
      assert.equal(row.children.length, 1);
      const cell = row.children[0];
      assert.equal(cell.tagName, "td");
      assert.equal(cell.className, "user-table-empty");
      assert.equal(cell.colSpan, 8);
      assert.equal(cell.textContent, `Failed to load users: ${message}`);
      assert.equal(cell.children.length, 0);
      assert.equal(h.table.html, undefined, "error text must not reach an HTML parser");
    });
  }
});

test("empty, missing and unexpected user-list error content uses safe fallbacks", async (t) => {
  for (const message of ["", "  ", undefined, null, 7, {}, ["<script>"]]) {
    await t.test(String(message), async () => {
      const h = listFixture({ ok: false, status: 503, statusText: "Service unavailable",
        json: async () => ({ error: { message } }) });
      await h.load();
      assert.equal(h.table.children[0]?.children[0]?.textContent,
        "Failed to load users: Service unavailable");
    });
  }
});
