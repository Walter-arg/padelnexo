// Tests del modulo puro src/utils/registrationConflict.js. Mismo mecanismo
// que los demas tests de esta carpeta.

const Module = require("module");
const fs = require("fs");
const path = require("path");
const test = require("node:test");
const assert = require("node:assert/strict");
const babel = require("@babel/core");

const TARGET_PATH = path.join(__dirname, "..", "registrationConflict.js");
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

const { getConflictingPlayerName } = require("../registrationConflict.js");

test("getConflictingPlayerName: devuelve el nombre del jugador 1 si es el que choca", () => {
  const registration = { player1Id: "p1", player1Name: "Juan Perez", player2Id: "p2", player2Name: "Ana Diaz" };
  const name = getConflictingPlayerName(registration, new Set(["p1"]));
  assert.equal(name, "Juan Perez");
});

test("getConflictingPlayerName: devuelve el nombre del jugador 2 si es el que choca", () => {
  const registration = { player1Id: "p1", player1Name: "Juan Perez", player2Id: "p2", player2Name: "Ana Diaz" };
  const name = getConflictingPlayerName(registration, new Set(["p2"]));
  assert.equal(name, "Ana Diaz");
});

test("getConflictingPlayerName: si ninguno de los 2 ids coincide, devuelve vacio", () => {
  const registration = { player1Id: "p1", player1Name: "Juan Perez", player2Id: "p2", player2Name: "Ana Diaz" };
  const name = getConflictingPlayerName(registration, new Set(["p3"]));
  assert.equal(name, "");
});

test("getConflictingPlayerName: sin registration, devuelve vacio sin explotar", () => {
  const name = getConflictingPlayerName(undefined, new Set(["p1"]));
  assert.equal(name, "");
});
