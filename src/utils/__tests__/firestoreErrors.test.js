// Tests del modulo puro src/utils/firestoreErrors.js. Mismo mecanismo que
// los demas tests de esta carpeta.

const Module = require("module");
const fs = require("fs");
const path = require("path");
const test = require("node:test");
const assert = require("node:assert/strict");
const babel = require("@babel/core");

const TARGET_PATH = path.join(__dirname, "..", "firestoreErrors.js");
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

const { getFriendlyFirestoreErrorMessage } = require("../firestoreErrors.js");

test("getFriendlyFirestoreErrorMessage: permission-denied devuelve el mensaje entendible por defecto", () => {
  const message = getFriendlyFirestoreErrorMessage({ code: "permission-denied", message: "Missing or insufficient permissions." });
  assert.equal(message, "No tenes permiso para hacer este cambio.");
});

test("getFriendlyFirestoreErrorMessage: permission-denied usa el mensaje personalizado si se pasa uno", () => {
  const message = getFriendlyFirestoreErrorMessage(
    { code: "permission-denied" },
    { permissionDeniedMessage: "No tenes permiso para editar esta liga." }
  );
  assert.equal(message, "No tenes permiso para editar esta liga.");
});

test("getFriendlyFirestoreErrorMessage: otro codigo de error devuelve error.message tal cual", () => {
  const message = getFriendlyFirestoreErrorMessage({ code: "unavailable", message: "Backend no disponible" });
  assert.equal(message, "Backend no disponible");
});

test("getFriendlyFirestoreErrorMessage: sin message ni code conocido, devuelve el fallback", () => {
  const message = getFriendlyFirestoreErrorMessage({}, { fallbackMessage: "Intenta de nuevo." });
  assert.equal(message, "Intenta de nuevo.");
});

test("getFriendlyFirestoreErrorMessage: error undefined no explota, devuelve el fallback por defecto", () => {
  const message = getFriendlyFirestoreErrorMessage(undefined);
  assert.equal(message, "Intenta nuevamente en unos instantes.");
});
