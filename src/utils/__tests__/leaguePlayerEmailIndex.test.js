// Tests del modulo puro src/utils/leaguePlayerEmailIndex.js. Mismo mecanismo
// que los demas tests de esta carpeta.

const Module = require("module");
const fs = require("fs");
const path = require("path");
const test = require("node:test");
const assert = require("node:assert/strict");
const babel = require("@babel/core");

const TARGET_PATH = path.join(__dirname, "..", "leaguePlayerEmailIndex.js");
const originalJsLoader = Module._extensions[".js"];

Module._extensions[".js"] = function patchedJsLoader(moduleInstance, filename) {
  if (filename !== TARGET_PATH) {
    return originalJsLoader(moduleInstance, filename);
  }

  const source = fs.readFileSync(filename, "utf8");
  const { code } = babel.transform(source, {
    babelrc: false,
    configFile: false,
    filename,
    plugins: [require.resolve("@babel/plugin-transform-modules-commonjs")],
  });

  moduleInstance._compile(code, filename);
};

const { computePendingLinkEmailsLower } = require("../leaguePlayerEmailIndex.js");

test("computePendingLinkEmailsLower: solo guest (sin linkedUserId) con email, normalizado y sin duplicados", () => {
  const result = computePendingLinkEmailsLower([
    { email: "Ana@Gmail.com", linkedUserId: "" },
    { email: "ANA@gmail.com ", linkedUserId: "" },
    { email: "luz@test.com", linkedUserId: "uid-1" },
    { email: "", linkedUserId: "" },
  ]);
  assert.deepEqual(result, ["ana@gmail.com"]);
});

test("computePendingLinkEmailsLower: array vacio o sin jugadores da []", () => {
  assert.deepEqual(computePendingLinkEmailsLower([]), []);
  assert.deepEqual(computePendingLinkEmailsLower(undefined), []);
});
