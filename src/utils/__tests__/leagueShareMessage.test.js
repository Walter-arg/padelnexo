// Tests del modulo puro src/utils/leagueShareMessage.js. Mismo mecanismo
// que los demas tests de esta carpeta.

const Module = require("module");
const fs = require("fs");
const path = require("path");
const test = require("node:test");
const assert = require("node:assert/strict");
const babel = require("@babel/core");

const TARGET_PATH = path.join(__dirname, "..", "leagueShareMessage.js");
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

const { buildLeagueShareMessage } = require("../leagueShareMessage.js");

test("buildLeagueShareMessage: pareja, dia fijo con horario, incluye sede y link", () => {
  const league = {
    nombre: "Liga Martes",
    teamType: "pair",
    categoria: "6ta",
    complejoNombre: "Club Norte",
    scheduleConfig: { mode: "fixed_day", dayKey: "tuesday", timeSlots: ["19:00"] },
  };
  const message = buildLeagueShareMessage(league, "https://www.padelnexo.com.ar/inscripcion-liga/abc");
  assert.match(message, /Liga Martes/);
  assert.match(message, /En pareja/);
  assert.match(message, /6ta/);
  assert.match(message, /Martes 19:00/);
  assert.match(message, /Club Norte/);
  assert.match(message, /https:\/\/www\.padelnexo\.com\.ar\/inscripcion-liga\/abc/);
});

test("buildLeagueShareMessage: individual, coordinacion semanal, sin sede cargada", () => {
  const league = {
    nombre: "Liga Individual",
    teamType: "individual",
    categoria: "Libre",
    complejoNombre: "",
    scheduleConfig: { mode: "weekly_coordination", timeSlots: [] },
  };
  const message = buildLeagueShareMessage(league, "https://www.padelnexo.com.ar/inscripcion-liga/xyz");
  assert.match(message, /Individual/);
  assert.match(message, /A coordinar semana a semana/);
  assert.doesNotMatch(message, /undefined/);
});
