// Tests del modulo puro src/utils/zoneScheduling.js. Mismo mecanismo que
// scheduleValidation.test.js/timeOfDay.test.js: node --test con un loader
// minimo que pasa el modulo (sintaxis ESM) por @babel/core antes de
// requerirlo, sin instalar nada nuevo. Mismos casos que
// lib/__tests__/tournamentZones.test.ts y lib/__tests__/autoSchedule.test.ts
// del lado web (archivo gemelo).

const Module = require("module");
const fs = require("fs");
const path = require("path");
const test = require("node:test");
const assert = require("node:assert/strict");
const babel = require("@babel/core");

const ZONE_SCHEDULING_PATH = path.join(__dirname, "..", "zoneScheduling.js");
const originalJsLoader = Module._extensions[".js"];

Module._extensions[".js"] = function patchedJsLoader(moduleInstance, filename) {
  if (filename !== ZONE_SCHEDULING_PATH) {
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
  parseEndTimeToMinutes,
  doScheduleRangesOverlap,
  normalizeZoneVenueSchedules,
  getOutOfRangeScheduleDayKeys,
  buildZoneMatchSchedulingSlots,
  buildAvailabilityWarningForParticipants,
  buildAutoMatchSchedules,
  buildAutoMatchSchedulesAcrossZones,
  getPlanningMatchPairNumbers,
  buildCrossCategoryMatchSummary,
  parseTimeToMinutes,
} = require("../zoneScheduling.js");

function makeZone(id, label, registrationIds) {
  return { id, label, registrationIds, matchSchedules: {} };
}

function makeVenueSchedule(dayKey, from, to, courts = 1) {
  return {
    id: `s-${dayKey}-${from}`,
    venueId: "v1",
    venueName: "Club Central",
    dayKey,
    from,
    to,
    courts,
    selectedCourtIndices: Array.from({ length: courts }, (_, i) => i + 1),
    useForZones: true,
    useForBracket: false,
  };
}

// ── parseEndTimeToMinutes / doScheduleRangesOverlap ──────────────────────

test("parseEndTimeToMinutes: '00:00' es fin de dia (1440), cualquier otro horario se parsea normal", () => {
  assert.equal(parseEndTimeToMinutes("00:00"), 24 * 60);
  assert.equal(parseEndTimeToMinutes("18:00"), 18 * 60);
});

test("doScheduleRangesOverlap: dos franjas que se pisan de verdad superponen", () => {
  assert.equal(doScheduleRangesOverlap("08:00", "12:00", "10:00", "14:00"), true);
});

test("doScheduleRangesOverlap: franjas que solo se tocan en la punta (12-16 y 16-20) NO superponen", () => {
  assert.equal(doScheduleRangesOverlap("12:00", "16:00", "16:00", "20:00"), false);
});

test("doScheduleRangesOverlap: una franja que termina a medianoche se compara bien, sin falso superposicion con la manana", () => {
  assert.equal(doScheduleRangesOverlap("16:00", "00:00", "08:00", "12:00"), false);
});

test("doScheduleRangesOverlap: una franja que termina a medianoche SI superpone si de verdad se pisan", () => {
  assert.equal(doScheduleRangesOverlap("16:00", "00:00", "20:00", "22:00"), true);
});

// ── normalizeZoneVenueSchedules ───────────────────────────────────────────

test("regresion: normalizeZoneVenueSchedules ya no rechaza una franja que termina a medianoche", () => {
  const result = normalizeZoneVenueSchedules(
    [{ id: "s1", venueId: "v1", dayKey: "2026-03-06", from: "18:00", to: "00:00", courts: 1 }],
    [{ key: "2026-03-06" }],
    [{ id: "v1", name: "Club Central" }]
  );
  assert.equal(result.length, 1, "la franja 18:00-00:00 tiene que sobrevivir, no quedar rechazada");
  assert.equal(result[0].to, "00:00");
});

// ── getOutOfRangeScheduleDayKeys ──────────────────────────────────────────

test("getOutOfRangeScheduleDayKeys: detecta el dia de una franja que cae fuera de las fechas del torneo", () => {
  const entries = [
    { id: "s1", venueId: "v1", dayKey: "2026-03-06", from: "16:00", to: "00:00" },
    { id: "s2", venueId: "v1", dayKey: "2026-03-09", from: "10:00", to: "14:00" },
  ];
  const result = getOutOfRangeScheduleDayKeys(entries, [{ key: "2026-03-06" }, { key: "2026-03-07" }]);
  assert.deepEqual(result, ["2026-03-09"]);
});

test("getOutOfRangeScheduleDayKeys: sin franjas fuera de fecha, devuelve vacio", () => {
  const entries = [{ id: "s1", venueId: "v1", dayKey: "2026-03-06", from: "16:00", to: "00:00" }];
  assert.deepEqual(getOutOfRangeScheduleDayKeys(entries, [{ key: "2026-03-06" }]), []);
});

test("getOutOfRangeScheduleDayKeys: no repite el mismo dia dos veces aunque haya varias franjas ese dia", () => {
  const entries = [
    { id: "s1", venueId: "v1", dayKey: "2026-03-09", from: "08:00", to: "12:00" },
    { id: "s2", venueId: "v1", dayKey: "2026-03-09", from: "16:00", to: "00:00" },
  ];
  assert.deepEqual(getOutOfRangeScheduleDayKeys(entries, [{ key: "2026-03-06" }]), ["2026-03-09"]);
});

// ── Flujo completo (normalizeZoneVenueSchedules -> filtro useForZones ->
// buildAutoMatchSchedules), igual que lo hace TournamentFixtureScreen.js en
// handleCreateNewAutoZones. Regresion puntual pedida por el organizador:
// sospecho que una franja que termina a medianoche ("00:00") en el camino
// real del armado automatico se seguia interpretando como minuto 0 (fin de
// dia = inicio de dia -> duracion negativa -> cero horarios). Estos tests
// prueban el pipeline COMPLETO (no solo buildZoneMatchSchedulingSlots en
// aislado) con franjas reales que terminan a medianoche.
const VENUES_FIXTURE = [{ id: "v1", name: "Club Central" }];
const DAY_OPTIONS_FIXTURE = [{ key: "2026-03-06" }, { key: "2026-03-07" }];

function fullAutoMatchPipeline(rawSchedules, zones, registrationsById, durationMinutes = 75) {
  const normalized = normalizeZoneVenueSchedules(rawSchedules, DAY_OPTIONS_FIXTURE, VENUES_FIXTURE);
  const activeVenueSchedules = normalized.filter((s) => s.useForZones);
  return { normalized, activeVenueSchedules, ...buildAutoMatchSchedules(zones, registrationsById, activeVenueSchedules, durationMinutes) };
}

test("flujo completo: franja unica 16:00 a 00:00 (termina a medianoche) agenda TODOS los partidos, ninguno queda sin horario", () => {
  const registrationsById = new Map(
    ["p1", "p2", "p3", "p4"].map((id) => [id, { availability: {} }])
  );
  const zones = [makeZone("zone-a", "Zona A", ["p1", "p2", "p3", "p4"])];
  const rawSchedules = [
    { id: "s1", venueId: "v1", dayKey: "2026-03-06", from: "16:00", to: "00:00", courts: 2, useForZones: true },
  ];

  const { normalized, activeVenueSchedules, zones: scheduled, needsReviewCount } = fullAutoMatchPipeline(
    rawSchedules,
    zones,
    registrationsById
  );

  assert.equal(normalized.length, 1, "la franja 16:00-00:00 tiene que sobrevivir la normalizacion");
  assert.equal(activeVenueSchedules.length, 1);
  assert.equal(needsReviewCount, 0);
  for (const matchKey of ["1 vs 2", "3 vs 4", "G vs G", "P vs P"]) {
    const match = scheduled[0].matchSchedules[matchKey];
    assert.ok(
      match?.dayKey && match?.startTime && match?.venueId,
      `${matchKey} deberia tener dia/hora/cancha/sede asignados (franja 16:00-00:00)`
    );
  }
});

test("flujo completo: dos franjas el mismo dia (08:00-12:00 y 16:00-00:00, con hueco de por medio) agendan todos los partidos de 2 zonas", () => {
  const registrationsById = new Map(
    ["p1", "p2", "p3", "p4", "p5", "p6", "p7", "p8"].map((id) => [id, { availability: {} }])
  );
  const zones = [
    makeZone("zone-a", "Zona A", ["p1", "p2", "p3", "p4"]),
    makeZone("zone-b", "Zona B", ["p5", "p6", "p7", "p8"]),
  ];
  const rawSchedules = [
    { id: "s1", venueId: "v1", dayKey: "2026-03-06", from: "08:00", to: "12:00", courts: 2, useForZones: true },
    { id: "s2", venueId: "v1", dayKey: "2026-03-06", from: "16:00", to: "00:00", courts: 2, useForZones: true },
  ];

  const { normalized, zones: scheduled, needsReviewCount } = fullAutoMatchPipeline(rawSchedules, zones, registrationsById);

  assert.equal(normalized.length, 2, "las dos franjas del mismo dia tienen que sobrevivir, ninguna se pisa (08-12 y 16-00)");
  // Con solo 2 canchas y 2 zonas de 4 (8 partidos) compitiendo por el mismo
  // pool, es ESPERABLE que algun "G vs G"/"P vs P" no pueda arrancar justo
  // cuando termina su partido ancla (11:45) porque ahi no hay ningun slot
  // (el hueco real de 12 a 16) y tenga que correrse al proximo libre (16:00,
  // nivel 2) -> eso es un needsReview LEGITIMO, no un bug. Lo que importa
  // (los asserts de abajo) es que ESE partido de todos modos quede con
  // dia/hora/cancha asignados, nunca vacio.
  assert.ok(needsReviewCount <= 1, `needsReviewCount inesperadamente alto: ${needsReviewCount}`);
  for (const zone of scheduled) {
    for (const matchKey of ["1 vs 2", "3 vs 4", "G vs G", "P vs P"]) {
      const match = zone.matchSchedules[matchKey];
      assert.ok(match?.dayKey && match?.startTime && match?.venueId, `${zone.id} ${matchKey} deberia tener horario`);
    }
  }
});

test("flujo completo: dos dias distintos, cada uno con su propia franja que termina a medianoche, agendan todos los partidos", () => {
  const registrationsById = new Map(
    ["p1", "p2", "p3", "p4", "p5", "p6", "p7", "p8"].map((id) => [id, { availability: {} }])
  );
  const zones = [
    makeZone("zone-a", "Zona A", ["p1", "p2", "p3", "p4"]),
    makeZone("zone-b", "Zona B", ["p5", "p6", "p7", "p8"]),
  ];
  const rawSchedules = [
    { id: "s1", venueId: "v1", dayKey: "2026-03-06", from: "16:00", to: "00:00", courts: 2, useForZones: true },
    { id: "s2", venueId: "v1", dayKey: "2026-03-07", from: "16:00", to: "00:00", courts: 2, useForZones: true },
  ];

  const { normalized, zones: scheduled, needsReviewCount } = fullAutoMatchPipeline(rawSchedules, zones, registrationsById);

  assert.equal(normalized.length, 2);
  assert.equal(needsReviewCount, 0);
  for (const zone of scheduled) {
    for (const matchKey of ["1 vs 2", "3 vs 4", "G vs G", "P vs P"]) {
      const match = zone.matchSchedules[matchKey];
      assert.ok(match?.dayKey && match?.startTime && match?.venueId, `${zone.id} ${matchKey} deberia tener horario`);
    }
  }
});

test("regresion: varias franjas para la misma sede y dia sobreviven (no se dedupean/reemplazan)", () => {
  const result = normalizeZoneVenueSchedules(
    [
      { id: "s1", venueId: "v1", dayKey: "2026-03-07", from: "08:00", to: "12:00", courts: 1 },
      { id: "s2", venueId: "v1", dayKey: "2026-03-07", from: "16:00", to: "00:00", courts: 1 },
    ],
    [{ key: "2026-03-07" }],
    [{ id: "v1", name: "Club Central" }]
  );
  assert.equal(result.length, 2, "las dos franjas del sabado tienen que sobrevivir, no pisarse entre si");
});

// ── buildZoneMatchSchedulingSlots ─────────────────────────────────────────

test("regresion: buildZoneMatchSchedulingSlots genera horarios para una franja que termina a medianoche", () => {
  const schedule = {
    id: "s1", venueId: "v1", venueName: "Club Central", dayKey: "2026-03-06",
    from: "22:00", to: "00:00", courts: 1, selectedCourtIndices: [1], useForZones: true, useForBracket: false,
  };
  const slots = buildZoneMatchSchedulingSlots([schedule], 75);
  assert.ok(slots.length > 0, "tiene que generar al menos un horario (antes quedaba vacio por el bug de medianoche)");
  assert.equal(slots[0].startMinutes, 22 * 60);
});

test("buildZoneMatchSchedulingSlots: con dos franjas separadas en el mismo dia (hueco al medio), no se genera ningun horario dentro del hueco", () => {
  const schedules = [
    makeVenueSchedule("2026-03-07", "08:00", "12:00"),
    makeVenueSchedule("2026-03-07", "16:00", "00:00"),
  ];
  const slots = buildZoneMatchSchedulingSlots(schedules, 75);
  assert.ok(slots.length > 0);
  const huecoSlots = slots.filter((slot) => slot.startMinutes >= 12 * 60 && slot.startMinutes < 16 * 60);
  assert.equal(huecoSlots.length, 0, "no puede haber ningun horario con inicio dentro del hueco (12 a 16)");
});

test("buildZoneMatchSchedulingSlots: un partido no puede empezar dentro de una franja y terminar en el hueco", () => {
  const schedules = [
    makeVenueSchedule("2026-03-07", "08:00", "12:00"),
    makeVenueSchedule("2026-03-07", "16:00", "00:00"),
  ];
  const slots = buildZoneMatchSchedulingSlots(schedules, 75);
  const crossesIntoGap = slots.some((slot) => slot.startMinutes < 12 * 60 && slot.endMinutes > 12 * 60);
  assert.equal(crossesIntoGap, false, "ningun horario puede terminar despues de las 12 si empezo antes (cruzaria el hueco)");
});

// ── buildAvailabilityWarningForParticipants ──────────────────────────────

test("buildAvailabilityWarningForParticipants: funciona igual con un objeto plano { [id]: registration } (TournamentZonePlanningScreen.js) que con un Map (TournamentFixtureScreen.js)", () => {
  const registrationById = {
    "pair-1": { availability: { "2026-03-06": { quickSlots: ["morning"], customSlots: [] } } },
    "pair-2": { availability: { "2026-03-06": { quickSlots: ["night"], customSlots: [] } } },
  };
  const warning = buildAvailabilityWarningForParticipants(["pair-1", "pair-2"], registrationById, "2026-03-06", 19 * 60);
  assert.equal(warning, "Este horario esta fuera de la disponibilidad cargada por alguna de las parejas.");
});

test("buildAvailabilityWarningForParticipants: vacio si todas las parejas cargaron esa hora", () => {
  const registrationsById = new Map([
    ["pair-1", { availability: { "2026-03-06": { quickSlots: ["night"], customSlots: [] } } }],
    ["pair-2", { availability: { "2026-03-06": { quickSlots: [], customSlots: [{ from: "19:00", to: "21:00" }] } } }],
  ]);
  const warning = buildAvailabilityWarningForParticipants(["pair-1", "pair-2"], registrationsById, "2026-03-06", 19 * 60 + 30);
  assert.equal(warning, "");
});

test("buildAvailabilityWarningForParticipants: advierte si alguna pareja no cargo esa hora", () => {
  const registrationsById = new Map([
    ["pair-1", { availability: { "2026-03-06": { quickSlots: ["morning"], customSlots: [] } } }],
    ["pair-2", { availability: { "2026-03-06": { quickSlots: ["night"], customSlots: [] } } }],
  ]);
  const warning = buildAvailabilityWarningForParticipants(["pair-1", "pair-2"], registrationsById, "2026-03-06", 19 * 60);
  assert.equal(warning, "Este horario esta fuera de la disponibilidad cargada por alguna de las parejas.");
});

test("buildAvailabilityWarningForParticipants: una pareja sin ficha en el mapa no rompe el chequeo", () => {
  const registrationsById = new Map([["pair-1", { availability: { "2026-03-06": { quickSlots: ["night"], customSlots: [] } } }]]);
  const warning = buildAvailabilityWarningForParticipants(["pair-1", "pair-missing"], registrationsById, "2026-03-06", 19 * 60);
  assert.equal(warning, "");
});

test("regresion: sin disponibilidad cargada por NINGUNA pareja, ningun horario trae advertencia", () => {
  const registrationsById = new Map([
    ["pair-1", { availability: {} }],
    ["pair-2", { availability: {} }],
  ]);
  const warning = buildAvailabilityWarningForParticipants(["pair-1", "pair-2"], registrationsById, "2026-03-06", 19 * 60);
  assert.equal(warning, "");
});

test("regresion: una pareja sin disponibilidad cargada para ESE dia (aunque cargo otro dia) no genera advertencia ese dia", () => {
  const registrationsById = new Map([
    ["pair-1", { availability: { "2026-03-07": { quickSlots: ["night"], customSlots: [] } } }], // cargo el sabado, no el viernes
    ["pair-2", { availability: {} }],
  ]);
  const warning = buildAvailabilityWarningForParticipants(["pair-1", "pair-2"], registrationsById, "2026-03-06", 19 * 60);
  assert.equal(warning, "");
});

// ── buildAutoMatchSchedules / buildAutoMatchSchedulesAcrossZones ─────────

test("buildAutoMatchSchedules: con disponibilidad amplia, todos los partidos quedan agendados sin advertencias", () => {
  const registrationsById = new Map([
    ["p1", { availability: {} }], ["p2", { availability: {} }], ["p3", { availability: {} }], ["p4", { availability: {} }],
  ]);
  const zones = [makeZone("zone-a", "Zona A", ["p1", "p2", "p3", "p4"])];
  const venueSchedules = [makeVenueSchedule("2026-03-06", "09:00", "23:00", 2)];

  const { zones: scheduled, unassignedCount, needsReviewCount } = buildAutoMatchSchedules(zones, registrationsById, venueSchedules, 75);

  assert.equal(unassignedCount, 0);
  assert.equal(needsReviewCount, 0);
  for (const matchKey of ["1 vs 2", "3 vs 4", "G vs G", "P vs P"]) {
    const match = scheduled[0].matchSchedules[matchKey];
    assert.ok(match?.dayKey && match?.startTime && match?.venueId, `${matchKey} deberia tener horario asignado`);
  }
});

test("buildAutoMatchSchedules: zona de 4 agenda G vs G y P vs P en secuencia, pegados a los partidos numericos", () => {
  const registrationsById = new Map([
    ["p1", { availability: {} }], ["p2", { availability: {} }], ["p3", { availability: {} }], ["p4", { availability: {} }],
  ]);
  const zones = [makeZone("zone-a", "Zona A", ["p1", "p2", "p3", "p4"])];
  const venueSchedules = [makeVenueSchedule("2026-03-06", "09:00", "23:00", 2)];
  const durationMinutes = 75;

  const { zones: scheduled } = buildAutoMatchSchedules(zones, registrationsById, venueSchedules, durationMinutes);
  const matchSchedules = scheduled[0].matchSchedules;

  const endMinutesOf = (matchKey) => parseTimeToMinutes(matchSchedules[matchKey].startTime) + durationMinutes;
  const anchorEnd = Math.max(endMinutesOf("1 vs 2"), endMinutesOf("3 vs 4"));
  const gvgStart = parseTimeToMinutes(matchSchedules["G vs G"].startTime);
  const pvpStart = parseTimeToMinutes(matchSchedules["P vs P"].startTime);

  assert.equal(gvgStart, anchorEnd, "G vs G tiene que arrancar justo cuando termina el mas tardio de 1 vs 2 / 3 vs 4");
  assert.equal(pvpStart, gvgStart + durationMinutes, "P vs P tiene que arrancar justo cuando termina G vs G");
});

// Regresion: el boton "Armado automatico" de la app reportaba exito aunque
// no se haya asignado ningun horario, porque needsReviewCount quedaba en 0
// tanto cuando todo salia bien como cuando buildZoneMatchSchedulingSlots no
// generaba NINGUN slot (franja mas corta que la duracion de partido). La
// pantalla ahora chequea buildZoneMatchSchedulingSlots(...).length por su
// cuenta antes de llamar a esta funcion (ver TournamentFixtureScreen.js),
// pero este test documenta el comportamiento exacto que esa pantalla tiene
// que detectar: zonas devueltas SIN CAMBIOS, needsReviewCount 0.
test("buildAutoMatchSchedules: flujo completo - si la franja cargada es mas corta que la duracion de partido, no asigna NADA (zonas sin cambios, needsReviewCount 0, no explota)", () => {
  const registrationsById = new Map([
    ["p1", { availability: {} }], ["p2", { availability: {} }], ["p3", { availability: {} }], ["p4", { availability: {} }],
  ]);
  const zones = [makeZone("zone-a", "Zona A", ["p1", "p2", "p3", "p4"])];
  const venueSchedules = [makeVenueSchedule("2026-03-06", "19:00", "20:00", 1)]; // 60 min, partidos de 75

  const slots = buildZoneMatchSchedulingSlots(venueSchedules, 75);
  assert.equal(slots.length, 0, "una franja de 60 min no puede generar ningun slot de 75 min");

  const { zones: scheduled, unassignedCount, needsReviewCount } = buildAutoMatchSchedules(zones, registrationsById, venueSchedules, 75);
  assert.deepEqual(scheduled, zones, "sin slots, las zonas vuelven exactamente como entraron (ningun matchSchedule asignado)");
  assert.equal(unassignedCount, 0);
  assert.equal(needsReviewCount, 0);
});

// Flujo completo real: zonas armadas desde cero (sin matchSchedules previos)
// + franja que SI alcanza para la duracion configurada -> todos los
// partidos de las 2 zonas quedan con horario, sin pisarse cancha/pareja.
test("buildAutoMatchSchedules: flujo completo - 2 zonas de 4 recien armadas quedan con los 8 partidos agendados sin pisarse", () => {
  const registrationsById = new Map(
    ["p1", "p2", "p3", "p4", "p5", "p6", "p7", "p8"].map((id) => [id, { availability: {} }])
  );
  const zones = [
    makeZone("zone-a", "Zona A", ["p1", "p2", "p3", "p4"]),
    makeZone("zone-b", "Zona B", ["p5", "p6", "p7", "p8"]),
  ];
  const venueSchedules = [makeVenueSchedule("2026-03-06", "09:00", "23:00", 2)];

  const { zones: scheduled, unassignedCount, needsReviewCount } = buildAutoMatchSchedules(zones, registrationsById, venueSchedules, 75);

  assert.equal(unassignedCount, 0);
  assert.equal(needsReviewCount, 0);
  const seenSlots = new Set();
  for (const zone of scheduled) {
    for (const matchKey of ["1 vs 2", "3 vs 4", "G vs G", "P vs P"]) {
      const match = zone.matchSchedules[matchKey];
      assert.ok(match?.dayKey && match?.startTime && match?.venueId, `${zone.id} ${matchKey} deberia tener horario`);
      const slotKey = `${match.dayKey}|${match.startTime}|${match.venueId}|${match.courtIndex}`;
      assert.ok(!seenSlots.has(slotKey), `${slotKey} no deberia repetirse entre partidos de zonas distintas`);
      seenSlots.add(slotKey);
    }
  }
});

test("buildAutoMatchSchedules: si las dos parejas cargaron disponibilidad que nunca coincide, el partido se agenda igual (nivel 2) y queda contado como needsReview", () => {
  const registrationsById = new Map([
    ["p1", { availability: { "2026-03-06": { quickSlots: ["morning"], customSlots: [] } } }],
    ["p2", { availability: { "2026-03-06": { quickSlots: ["night"], customSlots: [] } } }],
  ]);
  const zones = [makeZone("zone-a", "Zona A", ["p1", "p2"])];
  const venueSchedules = [makeVenueSchedule("2026-03-06", "09:00", "23:00", 1)];

  const { unassignedCount, needsReviewCount } = buildAutoMatchSchedules(zones, registrationsById, venueSchedules, 75);
  assert.equal(unassignedCount, 0);
  assert.equal(needsReviewCount, 1);
});

test("buildAutoMatchSchedules: si no queda NINGUN horario con cancha libre, el ultimo partido se agenda igual (nivel 3, menos conflicto)", () => {
  const registrationsById = new Map([
    ["p1", { availability: {} }], ["p2", { availability: {} }],
    ["p3", { availability: {} }], ["p4", { availability: {} }],
  ]);
  const zones = [makeZone("zone-a", "Zona A", ["p1", "p2", "p3", "p4"])];
  const venueSchedules = [makeVenueSchedule("2026-03-06", "09:00", "10:15", 1)];

  const { zones: scheduled, unassignedCount, needsReviewCount } = buildAutoMatchSchedules(zones, registrationsById, venueSchedules, 75);

  assert.equal(unassignedCount, 0, "unassignedCount siempre tiene que ser 0: ya no se deja ningun partido sin horario");
  assert.ok(needsReviewCount >= 1, "al menos un partido tuvo que caer en el nivel de menos conflicto");
  for (const matchKey of ["1 vs 2", "3 vs 4"]) {
    const match = scheduled[0].matchSchedules[matchKey];
    assert.ok(match?.dayKey && match?.startTime, `${matchKey} tiene que tener un horario asignado, aunque choque con otro partido`);
  }
});

test("buildAutoMatchSchedulesAcrossZones: tambien agenda siempre, incluso sin disponibilidad compatible entre categorias", () => {
  const registrationsById = new Map([
    ["p1", { availability: { "2026-03-06": { quickSlots: ["morning"], customSlots: [] } } }],
    ["p2", { availability: { "2026-03-06": { quickSlots: ["night"], customSlots: [] } } }],
  ]);
  const zones = [{ ...makeZone("zone-a", "Zona A", ["p1", "p2"]), __tournamentId: "cat-a" }];
  const venueSchedules = [makeVenueSchedule("2026-03-06", "09:00", "23:00", 1)];

  const { unassignedCount, needsReviewCount, zones: scheduled } = buildAutoMatchSchedulesAcrossZones(zones, registrationsById, venueSchedules, 75);

  assert.equal(unassignedCount, 0);
  assert.equal(needsReviewCount, 1);
  const match = scheduled[0].matchSchedules["1 vs 2"];
  assert.ok(match?.dayKey && match?.startTime && match?.venueId);
});

test("buildAutoMatchSchedulesAcrossZones: tambien agenda G vs G y P vs P en una zona de 4 compartida entre categorias", () => {
  const registrationsById = new Map([
    ["p1", { availability: {} }], ["p2", { availability: {} }], ["p3", { availability: {} }], ["p4", { availability: {} }],
  ]);
  const zones = [{ ...makeZone("zone-a", "Zona A", ["p1", "p2", "p3", "p4"]), __tournamentId: "cat-a" }];
  const venueSchedules = [makeVenueSchedule("2026-03-06", "09:00", "23:00", 2)];

  const { zones: scheduled } = buildAutoMatchSchedulesAcrossZones(zones, registrationsById, venueSchedules, 75);
  const matchSchedules = scheduled[0].matchSchedules;
  for (const matchKey of ["G vs G", "P vs P"]) {
    assert.ok(matchSchedules[matchKey]?.dayKey && matchSchedules[matchKey]?.startTime && matchSchedules[matchKey]?.venueId);
  }
});

test("buildAutoMatchSchedules: zona de 2 (sin G vs G ni P vs P) no agrega esas claves", () => {
  const registrationsById = new Map([["p1", { availability: {} }], ["p2", { availability: {} }]]);
  const zones = [makeZone("zone-a", "Zona A", ["p1", "p2"])];
  const venueSchedules = [makeVenueSchedule("2026-03-06", "09:00", "23:00", 1)];

  const { zones: scheduled } = buildAutoMatchSchedules(zones, registrationsById, venueSchedules, 75);
  assert.equal(scheduled[0].matchSchedules["G vs G"], undefined);
  assert.equal(scheduled[0].matchSchedules["P vs P"], undefined);
});

// ── getPlanningMatchPairNumbers ────────────────────────────────────────────

test("getPlanningMatchPairNumbers: partido numerico devuelve los numeros directo del label", () => {
  assert.deepEqual(getPlanningMatchPairNumbers({}, ["p1", "p2"], "1 vs 2"), ["1", "2"]);
});

test("getPlanningMatchPairNumbers: G vs G sin resultados cargados de 1 vs 2 / 3 vs 4 devuelve vacio (zona incompleta)", () => {
  const zone = { matchSchedules: {} };
  const registrations = [{ id: "p1" }, { id: "p2" }, { id: "p3" }, { id: "p4" }];
  assert.deepEqual(getPlanningMatchPairNumbers(zone, registrations, "G vs G"), []);
});

test("getPlanningMatchPairNumbers: G vs G con los dos resultados cargados devuelve los 2 ganadores", () => {
  const zone = {
    matchSchedules: {
      "1 vs 2": { result: { winnerRegistrationId: "p1" } },
      "3 vs 4": { result: { winnerRegistrationId: "p4" } },
    },
  };
  const registrations = [{ id: "p1" }, { id: "p2" }, { id: "p3" }, { id: "p4" }];
  assert.deepEqual(getPlanningMatchPairNumbers(zone, registrations, "G vs G"), ["1", "4"]);
});

test("getPlanningMatchPairNumbers: P vs P con los dos resultados cargados devuelve los 2 perdedores", () => {
  const zone = {
    matchSchedules: {
      "1 vs 2": { result: { winnerRegistrationId: "p1" } },
      "3 vs 4": { result: { winnerRegistrationId: "p4" } },
    },
  };
  const registrations = [{ id: "p1" }, { id: "p2" }, { id: "p3" }, { id: "p4" }];
  assert.deepEqual(getPlanningMatchPairNumbers(zone, registrations, "P vs P"), ["2", "3"]);
});

// ── buildCrossCategoryMatchSummary ─────────────────────────────────────────

test("buildCrossCategoryMatchSummary: junta partidos agendados de 2 categorias distintas, ordenados cronologicamente", () => {
  const categoryA = {
    tournamentId: "t-7ma",
    categoryLabel: "7ma",
    categoryColor: { bg: "#fff", text: "#000" },
    zones: [
      {
        id: "zone-a",
        label: "Zona A",
        registrationIds: ["p1", "p2"],
        matchSchedules: { "1 vs 2": { dayKey: "2026-03-06", startTime: "18:00", venueId: "v1", courtIndex: 1 } },
      },
    ],
    registrationsById: new Map([
      ["p1", { id: "p1", pairLabel: "Lopez / Diaz" }],
      ["p2", { id: "p2", pairLabel: "Ruiz / Sosa" }],
    ]),
  };
  const categoryB = {
    tournamentId: "t-5ta",
    categoryLabel: "5ta",
    categoryColor: { bg: "#eee", text: "#111" },
    zones: [
      {
        id: "zone-x",
        label: "Zona X",
        registrationIds: ["p3", "p4"],
        matchSchedules: { "1 vs 2": { dayKey: "2026-03-06", startTime: "09:00", venueId: "v1", courtIndex: 2 } },
      },
    ],
    registrationsById: new Map([
      ["p3", { id: "p3", pairLabel: "Fernandez / Castro" }],
      ["p4", { id: "p4", pairLabel: "Gomez / Paz" }],
    ]),
  };

  const rows = buildCrossCategoryMatchSummary([categoryA, categoryB]);

  assert.equal(rows.length, 2);
  // 09:00 (5ta) tiene que salir ANTES que 18:00 (7ma), aunque 7ma se haya
  // pasado primero en el array de entrada - el orden es cronologico, no por
  // categoria.
  assert.equal(rows[0].categoryLabel, "5ta");
  assert.equal(rows[0].matchupLabel, "Fernandez / Castro vs Gomez / Paz");
  assert.equal(rows[1].categoryLabel, "7ma");
  assert.equal(rows[1].matchupLabel, "Lopez / Diaz vs Ruiz / Sosa");
});

test("buildCrossCategoryMatchSummary: ordena cronologicamente (dia y despues horario) mezclando categorias en dias distintos", () => {
  const categoryA = {
    tournamentId: "t-7ma",
    categoryLabel: "7ma",
    zones: [
      {
        id: "zone-a",
        label: "Zona A",
        registrationIds: ["p1", "p2"],
        matchSchedules: {
          // Dia 2, pero mas temprano que el partido de 5ta del dia 2.
          "1 vs 2": { dayKey: "2026-03-07", startTime: "09:00", venueId: "v1", courtIndex: 1 },
        },
      },
    ],
    registrationsById: new Map([
      ["p1", { id: "p1", pairLabel: "Lopez / Diaz" }],
      ["p2", { id: "p2", pairLabel: "Ruiz / Sosa" }],
    ]),
  };
  const categoryB = {
    tournamentId: "t-5ta",
    categoryLabel: "5ta",
    zones: [
      {
        id: "zone-x",
        label: "Zona X",
        registrationIds: ["p3", "p4"],
        matchSchedules: {
          // Dia 1, mas tarde en el reloj que el partido de 7ma del dia 1,
          // pero por ser un dia anterior tiene que listarse primero.
          "1 vs 2": { dayKey: "2026-03-06", startTime: "20:00", venueId: "v1", courtIndex: 2 },
        },
      },
    ],
    registrationsById: new Map([
      ["p3", { id: "p3", pairLabel: "Fernandez / Castro" }],
      ["p4", { id: "p4", pairLabel: "Gomez / Paz" }],
    ]),
  };
  const categoryC = {
    tournamentId: "t-6ta",
    categoryLabel: "6ta",
    zones: [
      {
        id: "zone-y",
        label: "Zona Y",
        registrationIds: ["p5", "p6"],
        matchSchedules: {
          "1 vs 2": { dayKey: "2026-03-07", startTime: "08:00", venueId: "v1", courtIndex: 3 },
        },
      },
    ],
    registrationsById: new Map([
      ["p5", { id: "p5", pairLabel: "Perez / Luna" }],
      ["p6", { id: "p6", pairLabel: "Vega / Diaz" }],
    ]),
  };

  const rows = buildCrossCategoryMatchSummary([categoryA, categoryB, categoryC]);

  assert.deepEqual(
    rows.map((row) => `${row.categoryLabel} ${row.dayKey} ${row.startTime}`),
    ["5ta 2026-03-06 20:00", "6ta 2026-03-07 08:00", "7ma 2026-03-07 09:00"]
  );
});

test("buildCrossCategoryMatchSummary: expone pairALabel/pairBLabel por separado para poder apilarlos", () => {
  const category = {
    tournamentId: "t-1",
    categoryLabel: "6ta",
    zones: [
      {
        id: "zone-a",
        label: "Zona A",
        registrationIds: ["p1", "p2"],
        matchSchedules: { "1 vs 2": { dayKey: "2026-03-06", startTime: "10:00", venueId: "v1", courtIndex: 1 } },
      },
    ],
    registrationsById: new Map([
      ["p1", { id: "p1", pairLabel: "Lopez / Diaz" }],
      ["p2", { id: "p2", pairLabel: "Ruiz / Sosa" }],
    ]),
  };

  const rows = buildCrossCategoryMatchSummary([category]);
  assert.equal(rows[0].pairALabel, "Lopez / Diaz");
  assert.equal(rows[0].pairBLabel, "Ruiz / Sosa");
  assert.equal(rows[0].matchupLabel, "Lopez / Diaz vs Ruiz / Sosa");
});

test("buildCrossCategoryMatchSummary: un partido sin dia u horario cargado no entra en el resumen", () => {
  const category = {
    tournamentId: "t-1",
    categoryLabel: "6ta",
    zones: [
      {
        id: "zone-a",
        label: "Zona A",
        registrationIds: ["p1", "p2"],
        matchSchedules: {},
      },
    ],
    registrationsById: new Map([
      ["p1", { id: "p1", pairLabel: "A" }],
      ["p2", { id: "p2", pairLabel: "B" }],
    ]),
  };

  assert.deepEqual(buildCrossCategoryMatchSummary([category]), []);
});

test("buildCrossCategoryMatchSummary: funciona con registrationsById como objeto plano (no solo Map)", () => {
  const category = {
    tournamentId: "t-1",
    categoryLabel: "6ta",
    zones: [
      {
        id: "zone-a",
        label: "Zona A",
        registrationIds: ["p1", "p2"],
        matchSchedules: { "1 vs 2": { dayKey: "2026-03-06", startTime: "10:00", venueId: "v1", courtIndex: 1 } },
      },
    ],
    registrationsById: { p1: { id: "p1", pairLabel: "A" }, p2: { id: "p2", pairLabel: "B" } },
  };

  const rows = buildCrossCategoryMatchSummary([category]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].matchupLabel, "A vs B");
});
