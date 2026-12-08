const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const vm = require("node:vm");
const source = readFileSync(join(__dirname, "../../assets/js/shared/auth-request.js"), "utf8");

module.exports = function installAuthRequest(context) {
  Object.assign(context.window, {
    fetch: context.fetch,
    AbortController,
    clearTimeout,
    setTimeout: context.window.setTimeout || setTimeout,
  });
  vm.runInContext(source, context);
};
