const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const vm = require("node:vm");
const source = readFileSync(join(__dirname, "../../assets/js/api/robot-api.js"), "utf8");
module.exports = function installDataErrors(window) {
  const endpoints = window.aegironRobotApi;
  vm.runInNewContext(source, { window });
  window.aegironRobotApi = { ...window.aegironRobotApi, ...endpoints };
};
