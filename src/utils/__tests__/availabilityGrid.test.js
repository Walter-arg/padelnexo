// Tests del modulo puro src/utils/availabilityGrid.js. Mismo mecanismo que
// los demas tests de esta carpeta. Mismos casos que
// lib/__tests__/availabilityGrid.test.ts del lado web (archivo gemelo).

const Module = require("module");
const fs = require("fs");
const path = require("path");
const test = require("node:test");
const assert = require("node:assert/strict");
const babel = require("@babel/core");

const TARGET_PATH = path.join(__dirname, "..", "availabilityGrid.js");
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

const {
  getHourColumnsForDay,
  formatHourRangeLabel,
  buildPairSelectionKey,
  parsePairSelectionKey,
} = require("../availabilityGrid.js");

test("buildPairSelectionKey / parsePairSelectionKey: ida y vuelta exacta", () => {
  const key = buildPairSelectionKey("tournament-a", "registration-1");
  assert.equal(key, "tournament-a::registration-1");
  assert.deepEqual(parsePairSelectionKey(key), { tournamentId: "tournament-a", registrationId: "registration-1" });
});

test("parsePairSelectionKey: una clave vacia o invalida no rompe, devuelve strings vacios", () => {
  assert.deepEqual(parsePairSelectionKey(""), { tournamentId: "", registrationId: "" });
  assert.deepEqual(parsePairSelectionKey(undefined), { tournamentId: "", registrationId: "" });
});

test("getHourColumnsForDay: sin horarios configurados para ese dia -> vacio", () => {
  const columns = getHourColumnsForDay([{ dayKey: "2026-03-06", from: "09:00", to: "13:00" }], "2026-03-07");
  assert.deepEqual(columns, []);
});

test("getHourColumnsForDay: toma el rango mas temprano a mas tardio entre varias franjas", () => {
  const columns = getHourColumnsForDay(
    [
      { dayKey: "2026-03-06", from: "09:00", to: "13:00" },
      { dayKey: "2026-03-06", from: "18:30", to: "23:00" },
    ],
    "2026-03-06"
  );
  assert.equal(columns[0].label, "09:00");
  assert.equal(columns[columns.length - 1].label, "22:00");
  assert.equal(columns.length, 14);
});

test("getHourColumnsForDay: las columnas del hueco entre dos franjas (13 a 18) quedan con covered=false", () => {
  const columns = getHourColumnsForDay(
    [
      { dayKey: "2026-03-06", from: "09:00", to: "13:00" },
      { dayKey: "2026-03-06", from: "18:00", to: "23:00" },
    ],
    "2026-03-06"
  );
  const gapColumns = columns.filter((col) => col.minutes >= 13 * 60 && col.minutes < 18 * 60);
  const coveredColumns = columns.filter((col) => col.minutes < 13 * 60 || col.minutes >= 18 * 60);
  assert.equal(gapColumns.length, 5, "9 a 23 son 14 columnas, de las cuales 13 a 18 son 5 de hueco");
  assert.ok(gapColumns.every((col) => col.covered === false), "ninguna columna del hueco (13 a 18) puede quedar covered=true");
  assert.ok(coveredColumns.every((col) => col.covered === true), "las columnas dentro de alguna franja tienen que quedar covered=true");
});

test("getHourColumnsForDay: sin huecos (una sola franja continua), todas las columnas quedan covered=true", () => {
  const columns = getHourColumnsForDay([{ dayKey: "2026-03-06", from: "09:00", to: "13:00" }], "2026-03-06");
  assert.ok(columns.every((col) => col.covered === true));
});

test("regresion: getHourColumnsForDay con una franja que termina a medianoche cubre hasta las 23:00, no colapsa a una sola columna", () => {
  const columns = getHourColumnsForDay([{ dayKey: "2026-03-06", from: "18:00", to: "00:00" }], "2026-03-06");
  assert.equal(columns[0].label, "18:00");
  assert.equal(columns[columns.length - 1].label, "23:00");
  assert.equal(columns.length, 6);
  assert.ok(columns.every((col) => col.covered === true));
});

test("formatHourRangeLabel: muestra un rango de una hora, y la ultima columna del dia se ve como 23-00", () => {
  assert.equal(formatHourRangeLabel(7 * 60), "07–08");
  assert.equal(formatHourRangeLabel(23 * 60), "23–00");
});
