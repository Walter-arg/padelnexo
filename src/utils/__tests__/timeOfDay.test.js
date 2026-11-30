// Tests del modulo puro src/utils/timeOfDay.js. Mismo mecanismo que
// scheduleValidation.test.js: node --test con un loader minimo que pasa el
// modulo (sintaxis ESM) por @babel/core antes de requerirlo, sin instalar
// nada nuevo.
//
// Se fija el huso horario a Argentina (donde corre la app) ANTES de tocar
// cualquier Date: los tests de isSuspiciousEpochDate dependen literalmente
// de "epoch en hora local son las 21:00" (UTC-3), y una maquina de CI
// corriendo en UTC u otro huso daria un resultado distinto sin esto.
process.env.TZ = "America/Argentina/Buenos_Aires";

const Module = require("module");
const fs = require("fs");
const path = require("path");
const test = require("node:test");
const assert = require("node:assert/strict");
const babel = require("@babel/core");

const TARGET_PATH = path.join(__dirname, "..", "timeOfDay.js");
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
  isValidTimeValue,
  buildDateFromTime,
  formatTimeValue,
  isSuspiciousEpochDate,
  resolveTimePickerTick,
} = require("../timeOfDay.js");

test("ida y vuelta: '22:00' -> Date -> '22:00'", () => {
  const date = buildDateFromTime("22:00");
  assert.equal(formatTimeValue(date), "22:00");
});

test("ida y vuelta: todas las horas del dia sobreviven sin correrse", () => {
  for (let hour = 0; hour < 24; hour += 1) {
    const value = `${String(hour).padStart(2, "0")}:15`;
    assert.equal(formatTimeValue(buildDateFromTime(value)), value);
  }
});

test("formatTimeValue siempre devuelve 24hs (no 12hs/AM-PM), sin importar la hora", () => {
  const date = new Date();
  date.setHours(22, 0, 0, 0); // 10 de la noche
  assert.equal(formatTimeValue(date), "22:00", "tiene que ser '22:00', nunca '10:00 PM' ni similar");

  const midnight = new Date();
  midnight.setHours(0, 5, 0, 0);
  assert.equal(formatTimeValue(midnight), "00:05");
});

test("buildDateFromTime con string vacio usa el fallback, nunca epoch", () => {
  const date = buildDateFromTime("");
  assert.equal(isSuspiciousEpochDate(date), false);
  assert.equal(formatTimeValue(date), "19:00");
});

test("buildDateFromTime con undefined usa el fallback, nunca epoch", () => {
  const date = buildDateFromTime(undefined);
  assert.equal(isSuspiciousEpochDate(date), false);
  assert.equal(formatTimeValue(date), "19:00");
});

test("buildDateFromTime acepta un fallback propio (para abrir el picker con la hora 'actual' en vez de 19:00 fijo)", () => {
  const date = buildDateFromTime("", "20:30");
  assert.equal(formatTimeValue(date), "20:30");
});

test("buildDateFromTime con formato de 12 horas (lo que devolveria toLocaleTimeString en un iPhone en ingles/12h) cae al fallback, nunca a epoch", () => {
  for (const garbage of ["9:00 PM", "10:00 p. m.", "9:00 AM", "21:00:00", "21", "21h00"]) {
    const date = buildDateFromTime(garbage);
    assert.equal(isSuspiciousEpochDate(date), false, `"${garbage}" no puede producir epoch`);
    assert.equal(Number.isNaN(date.getTime()), false, `"${garbage}" no puede producir una fecha invalida`);
  }
});

test("buildDateFromTime con basura (null, numero, objeto, NaN) nunca devuelve epoch ni fecha invalida", () => {
  for (const garbage of [null, 0, NaN, {}, [], "no es una hora"]) {
    const date = buildDateFromTime(garbage);
    assert.equal(isSuspiciousEpochDate(date), false, `${JSON.stringify(garbage)} no puede producir epoch`);
    assert.equal(Number.isNaN(date.getTime()), false, `${JSON.stringify(garbage)} no puede producir una fecha invalida`);
  }
});

test("formatTimeValue con una fecha invalida devuelve '' (no 'NaN:NaN'), para que isValidTimeValue la rechace", () => {
  const invalid = new Date("esto no es una fecha");
  assert.equal(formatTimeValue(invalid), "");
  assert.equal(isValidTimeValue(formatTimeValue(invalid)), false);
});

// ── Regresion real: el selector de horario de Crear Liga parecia "pegado"
// en 21:00 en iPhones de Argentina. isSuspiciousEpochDate es el guard nuevo
// que detecta esto antes de guardarlo (ver handleTimePickerChange en
// CreateLeagueScreen.js).

test("isSuspiciousEpochDate: epoch exacto (lo que el picker nativo puede devolver por una condicion de carrera en iOS) se detecta", () => {
  assert.equal(isSuspiciousEpochDate(new Date(0)), true);
});

test("isSuspiciousEpochDate: en Argentina (UTC-3), epoch se ve como 21:00 - confirma por que la pantalla quedaba 'pegada' ahi, no en otro horario", () => {
  assert.equal(formatTimeValue(new Date(0)), "21:00");
});

test("isSuspiciousEpochDate: una hora real elegida por el usuario, incluidas las 21:00 cargadas a proposito, no se confunde con epoch", () => {
  assert.equal(isSuspiciousEpochDate(buildDateFromTime("21:00")), false);
  assert.equal(isSuspiciousEpochDate(buildDateFromTime("09:00")), false);
  assert.equal(isSuspiciousEpochDate(new Date()), false);
});

test("isSuspiciousEpochDate: valores que no son Date (undefined, string, NaN) no rompen el chequeo", () => {
  assert.equal(isSuspiciousEpochDate(undefined), false);
  assert.equal(isSuspiciousEpochDate("2026-01-01"), false);
  assert.equal(isSuspiciousEpochDate(new Date(NaN)), false);
});

// ── resolveTimePickerTick: logica pura detras de useTimePickerDraft (ver
// src/hooks/useTimePickerDraft.js). Cubre los 4 casos (ignore/discard/
// confirm/draft) para los dos sistemas operativos.

test("resolveTimePickerTick: cancelar explicito (selectedDate undefined, tipico 'Cancelar' de Android) descarta", () => {
  assert.deepEqual(
    resolveTimePickerTick({ selectedDate: undefined, platformIsIOS: false, hasTarget: true }),
    { action: "discard" }
  );
  assert.deepEqual(
    resolveTimePickerTick({ selectedDate: undefined, platformIsIOS: true, hasTarget: true }),
    { action: "discard" }
  );
});

test("resolveTimePickerTick: fecha epoch espurea se ignora por completo (ni discard ni draft ni confirm)", () => {
  assert.deepEqual(
    resolveTimePickerTick({ selectedDate: new Date(0), platformIsIOS: true, hasTarget: true }),
    { action: "ignore" }
  );
  assert.deepEqual(
    resolveTimePickerTick({ selectedDate: new Date(0), platformIsIOS: false, hasTarget: true }),
    { action: "ignore" }
  );
});

test("resolveTimePickerTick: sin picker abierto (hasTarget=false) se ignora, aunque la fecha sea valida", () => {
  assert.deepEqual(
    resolveTimePickerTick({ selectedDate: buildDateFromTime("20:00"), platformIsIOS: true, hasTarget: false }),
    { action: "ignore" }
  );
});

test("resolveTimePickerTick: en Android, una fecha real confirma de inmediato", () => {
  assert.deepEqual(
    resolveTimePickerTick({ selectedDate: buildDateFromTime("20:00"), platformIsIOS: false, hasTarget: true }),
    { action: "confirm", value: "20:00" }
  );
});

test("resolveTimePickerTick: en iOS, una fecha real solo actualiza el borrador (no confirma todavia)", () => {
  assert.deepEqual(
    resolveTimePickerTick({ selectedDate: buildDateFromTime("20:00"), platformIsIOS: true, hasTarget: true }),
    { action: "draft", value: "20:00" }
  );
});
