// GEMELO: D:\PROYECTO-APP\padelnexo-web\lib\tournamentZones.ts (version web,
// TypeScript, solo la parte de horarios/franjas/armado automatico - esa
// version tiene ademas moldes de zona APA/FAP que la app resuelve de otra
// forma y no se portaron aca). Cualquier cambio de regla, de criterio de
// desempate o de mensaje aca tiene que replicarse tambien alla, y viceversa.
// Tests (mismos casos de los dos lados):
// src/utils/__tests__/zoneScheduling.test.js <-> lib/__tests__/tournamentZones.test.ts
// (y lib/__tests__/autoSchedule.test.ts para el armado automatico).
//
// Antes de este modulo, TournamentFixtureScreen.js y TournamentZonePlanningScreen.js
// tenian cada una su propia copia de esta logica, ya divergente entre si (ej.
// solo una reemplazaba franjas de sede en silencio en vez de permitir varias,
// y ninguna de las dos agendaba "G vs G"/"P vs P" ni tenia un 3er nivel de
// armado automatico). Ahora las dos usan este modulo unico.
//
// Es deliberadamente "puro": no importa React Native ni Firestore, para
// poder testearlo con node --test sin el runtime de Expo. Si importa
// QUICK_SLOT_DEFINITIONS de services/availabilityService.js porque ese
// archivo tambien es puro (sin dependencias) y es la fuente unica de esos
// horarios en la app - no se duplican aca.

import { QUICK_SLOT_DEFINITIONS } from "../services/availabilityService";
import { isValidTimeValue } from "./timeOfDay";

export const ZONE_MATCH_DURATION_MINUTES = 75;
export const AVAILABILITY_EXTENSION_MINUTES = 90;

export function parseTimeToMinutes(value = "") {
  const normalized = String(value || "").trim();
  if (!isValidTimeValue(normalized)) return 0;
  const [hours, minutes] = normalized.split(":").map((part) => Number.parseInt(part, 10));
  return hours * 60 + minutes;
}

// "00:00" como horario de FIN de una franja significa "hasta la medianoche"
// (fin del mismo dia), no el minuto 0: tomado literal, una franja que
// termina a medianoche quedaba rechazada por "el fin tiene que ser
// posterior al inicio" (0 <= cualquier from > 0), o colapsaba a una sola
// columna en la grilla. No se soporta cruzar al dia siguiente (ej. "01:00"
// como fin de una franja que arranca a las 22:00): esa franja se sigue
// rechazando igual que antes.
export function parseEndTimeToMinutes(value = "") {
  return value === "00:00" ? 24 * 60 : parseTimeToMinutes(value);
}

export function formatMinutesToTime(totalMinutes = 0) {
  const safeMinutes = Math.max(Math.round(Number(totalMinutes || 0)), 0) % (24 * 60);
  const hours = Math.floor(safeMinutes / 60);
  const minutes = safeMinutes % 60;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

// Dos franjas se superponen si se pisan en algun minuto; si solo se tocan en
// la punta (ej. 12:00-16:00 y 16:00-20:00) NO cuenta como superposicion, por
// eso la comparacion usa "<"/">" estrictos y no "<="/">=".
export function doScheduleRangesOverlap(aFrom, aTo, bFrom, bTo) {
  const aStart = parseTimeToMinutes(aFrom);
  const aEnd = parseEndTimeToMinutes(aTo);
  const bStart = parseTimeToMinutes(bFrom);
  const bEnd = parseEndTimeToMinutes(bTo);
  return aStart < bEnd && aEnd > bStart;
}

// Normaliza franjas de sede guardadas (zoneVenueSchedules): valida cada una
// por separado (sede real, dia dentro del torneo, horarios validos, fin
// posterior al inicio contando "00:00" como fin de dia), pero NO dedupea ni
// reemplaza por sede+dia - permite varias franjas para la misma sede y dia
// (ej. sabado 08-12 y 16-00), es responsabilidad de quien agrega/edita una
// franja nueva (ver doScheduleRangesOverlap) evitar que se pisen.
export function normalizeZoneVenueSchedules(entries = [], tournamentDayOptions = [], venues = []) {
  const allowedDayKeys = new Set((Array.isArray(tournamentDayOptions) ? tournamentDayOptions : []).map((day) => day.key));
  const venuesById = new Map((Array.isArray(venues) ? venues : []).map((venue) => [venue.id, venue]));

  return (Array.isArray(entries) ? entries : [])
    .map((entry, index) => {
      const venueId = String(entry?.venueId || "").trim();
      const venue = venuesById.get(venueId);
      const dayKey = String(entry?.dayKey || "").trim();
      const from = String(entry?.from || "").trim();
      const to = String(entry?.to || "").trim();
      const courts = Math.max(Number.parseInt(entry?.courts || "0", 10) || 0, 1);
      const rawIndices = Array.isArray(entry?.selectedCourtIndices)
        ? entry.selectedCourtIndices.filter((n) => Number.isInteger(n) && n >= 1 && n <= 50)
        : null;
      const selectedCourtIndices = rawIndices?.length
        ? [...rawIndices].sort((a, b) => a - b)
        : Array.from({ length: courts }, (_, i) => i + 1);

      if (!venueId || !venue || !allowedDayKeys.has(dayKey) || !isValidTimeValue(from) || !isValidTimeValue(to)) {
        return null;
      }

      if (parseEndTimeToMinutes(to) <= parseTimeToMinutes(from)) {
        return null;
      }

      return {
        id: String(entry?.id || `zone-schedule-${index + 1}`),
        venueId,
        venueName: venue.name || venue.nombre || `Sede ${index + 1}`,
        dayKey,
        from,
        to,
        courts: selectedCourtIndices.length,
        selectedCourtIndices,
        useForZones: Boolean(entry?.useForZones),
        useForBracket: Boolean(entry?.useForBracket),
      };
    })
    .filter(Boolean);
}

// normalizeZoneVenueSchedules descarta en silencio una franja cuyo dayKey
// no esta entre las fechas del torneo (junto con otros motivos de invalidez
// - sede inexistente, horario invalido). Esta funcion aisla especificamente
// ese motivo ("fuera de fecha") para poder avisarle al organizador, en vez
// de que la franja desaparezca sin explicacion entre Armado automatico y
// Editar zonas. Devuelve los dayKey (sin repetir) que quedaron afuera.
export function getOutOfRangeScheduleDayKeys(entries = [], tournamentDayOptions = []) {
  const allowedDayKeys = new Set((Array.isArray(tournamentDayOptions) ? tournamentDayOptions : []).map((day) => day.key));
  const outOfRangeDayKeys = new Set();

  (Array.isArray(entries) ? entries : []).forEach((entry) => {
    const dayKey = String(entry?.dayKey || "").trim();
    if (dayKey && !allowedDayKeys.has(dayKey)) {
      outOfRangeDayKeys.add(dayKey);
    }
  });

  return Array.from(outOfRangeDayKeys);
}

// Slots de horario/cancha concretos a partir de las franjas de sede. Cada
// franja genera sus propios slots de forma independiente (en incrementos de
// `durationMinutes` desde su propio "from" hasta su propio "to"), asi que
// si hay dos franjas separadas por un hueco para el mismo dia+sede (ej.
// 08-12 y 16-00), nunca se genera un slot que arranque dentro de una franja
// y termine en el hueco, ni un slot dentro del hueco mismo - el hueco
// simplemente no tiene franja que lo cubra.
export function buildZoneMatchSchedulingSlots(schedules = [], durationMinutes = ZONE_MATCH_DURATION_MINUTES) {
  const slots = [];

  (Array.isArray(schedules) ? schedules : []).forEach((schedule) => {
    const startMinutes = parseTimeToMinutes(schedule.from);
    const endMinutes = parseEndTimeToMinutes(schedule.to);

    if (endMinutes - startMinutes < durationMinutes) {
      return;
    }

    const courtIndices = Array.isArray(schedule.selectedCourtIndices) && schedule.selectedCourtIndices.length
      ? schedule.selectedCourtIndices
      : Array.from({ length: Number(schedule.courts || 1) }, (_, i) => i + 1);

    for (let currentMinutes = startMinutes; currentMinutes + durationMinutes <= endMinutes; currentMinutes += durationMinutes) {
      for (const courtIndex of courtIndices) {
        slots.push({
          id: `${schedule.id}-${courtIndex}-${currentMinutes}`,
          scheduleId: schedule.id,
          venueId: schedule.venueId,
          venueName: schedule.venueName,
          courtIndex,
          dayKey: schedule.dayKey,
          startMinutes: currentMinutes,
          endMinutes: currentMinutes + durationMinutes,
          timeLabel: `${formatMinutesToTime(currentMinutes)} hs`,
        });
      }
    }
  });

  // Deduplicar por identidad fisica: misma cancha/horario/dia/sede no puede
  // aparecer dos veces aunque venga de distintos entries de schedule.
  const seenPhysical = new Set();
  const deduped = slots.filter((slot) => {
    const key = `${slot.dayKey}|${slot.startMinutes}|${slot.venueId}|${slot.courtIndex}`;
    if (seenPhysical.has(key)) return false;
    seenPhysical.add(key);
    return true;
  });

  return deduped.sort((a, b) => {
    if (a.dayKey !== b.dayKey) return a.dayKey.localeCompare(b.dayKey, "es");
    if (a.startMinutes !== b.startMinutes) return a.startMinutes - b.startMinutes;
    if (a.venueName !== b.venueName) return a.venueName.localeCompare(b.venueName, "es");
    return a.courtIndex - b.courtIndex;
  });
}

export function buildPlanningMatchLabels(pairCount = 0) {
  if (pairCount === 2) return ["1 vs 2"];
  if (pairCount === 3) return ["1 vs 2", "1 vs 3", "2 vs 3"];
  if (pairCount === 4) return ["1 vs 2", "3 vs 4", "G vs G", "P vs P"];
  return [];
}

// ── Disponibilidad ──────────────────────────────────────────────────────

const QUICK_SLOT_MINUTE_RANGES = QUICK_SLOT_DEFINITIONS.reduce((map, slot) => {
  const from = parseTimeToMinutes(slot.from);
  let to = parseTimeToMinutes(slot.to);
  if (to <= from) to += 24 * 60; // ej. "late_night" 23:00-02:00
  map[slot.key] = { from, to };
  return map;
}, {});

function getDayTimeRanges(dayAvailability = {}) {
  const ranges = [];
  (dayAvailability?.quickSlots || []).forEach((key) => {
    const r = QUICK_SLOT_MINUTE_RANGES[key];
    if (r) ranges.push(r);
  });
  (dayAvailability?.customSlots || []).forEach((slot) => {
    const from = parseTimeToMinutes(slot?.from ?? slot?.startTime ?? slot?.start ?? "");
    const to = parseTimeToMinutes(slot?.to ?? slot?.endTime ?? slot?.end ?? "");
    if (to > from) ranges.push({ from, to });
  });
  return ranges;
}

export function getTotalAvailabilityMinutes(availability = {}) {
  return Object.values(availability || {}).reduce(
    (total, day) => total + getDayTimeRanges(day).reduce((sum, r) => sum + (r.to - r.from), 0),
    0
  );
}

// Punto en el tiempo (no un rango): usado para la advertencia de
// disponibilidad de un horario ya elegido/propuesto, SIN tolerancia.
export function isAvailableAtMinutes(availability = {}, dayKey = "", slotMinutes = 0) {
  const dayAvailability = availability?.[dayKey];
  if (!dayAvailability) return false;
  return getDayTimeRanges(dayAvailability).some((r) => slotMinutes >= r.from && slotMinutes < r.to);
}

function hasLoadedAvailabilityForDay(availability = {}, dayKey = "") {
  return getDayTimeRanges(availability?.[dayKey]).length > 0;
}

// Pareja sin ninguna disponibilidad cargada -> se la considera disponible
// siempre (eligio coordinar por chat, no restringe el armado automatico).
// Usado por el ARMADO AUTOMATICO (pickScheduleSlotForMatch) para filtrar
// candidatos "ideales"; chequea el RANGO completo del partido, con
// tolerancia (extensionMinutes) para los niveles 2/3 de busqueda.
export function isPairAvailableForSlot(availability = {}, dayKey = "", slotStartMinutes = 0, slotEndMinutes = 0, extensionMinutes = 0) {
  if (!Object.keys(availability || {}).length) return true;
  const dayAvailability = availability?.[dayKey];
  if (!dayAvailability) return false;
  const windows = getDayTimeRanges(dayAvailability);
  if (!windows.length) return false;
  return windows.some((w) => slotStartMinutes >= w.from - extensionMinutes && slotEndMinutes <= w.to + extensionMinutes);
}

// Busca una ficha de pareja ya sea en un Map (TournamentFixtureScreen.js)
// o en un objeto plano { [id]: registration } (TournamentZonePlanningScreen.js)
// - las dos pantallas llaman a buildAvailabilityWarningForParticipants con
// su propio tipo de "diccionario" de registraciones.
function lookupRegistration(registrationsById, pairId) {
  if (!registrationsById) return null;
  if (typeof registrationsById.get === "function") return registrationsById.get(pairId) || null;
  return registrationsById[pairId] || null;
}

// Mensaje de advertencia (nunca bloquea) cuando alguna de las parejas de un
// partido cargo disponibilidad para ese dia pero el horario candidato queda
// afuera de lo que cargo. Si la pareja no cargo NADA para ese dia (aunque
// haya cargado otros dias), no hay disponibilidad declarada contra la que
// comparar ESE dia puntual: no se advierte (si se advirtiera igual, con
// parejas que no cargan todos los dias -algo muy comun- la advertencia deja
// de significar algo). Distinto de isPairAvailableForSlot: esta funcion es
// para el AVISO al organizador (un punto en el tiempo, sin tolerancia), no
// para filtrar candidatos del armado automatico.
export function buildAvailabilityWarningForParticipants(participantIds = [], registrationsById, dayKey = "", startMinutes = 0) {
  const someoneUnavailable = (participantIds || []).some((pairId) => {
    const reg = lookupRegistration(registrationsById, pairId);
    if (!reg || !hasLoadedAvailabilityForDay(reg.availability, dayKey)) return false;
    return !isAvailableAtMinutes(reg.availability, dayKey, startMinutes);
  });
  return someoneUnavailable ? "Este horario esta fuera de la disponibilidad cargada por alguna de las parejas." : "";
}

// ── Resumen cronologico de partidos (multi-categoria) ─────────────────────

// Numeros de pareja (posicion 1-indexada dentro de zone.registrationIds) que
// juegan un partido dado. Para los partidos numericos ("1 vs 2") sale directo
// del label; "G vs G"/"P vs P" (zona de 4) dependen del resultado ya cargado
// de los partidos de apertura (1 vs 2, 3 vs 4) para saber que ganador/perdedor
// sigue jugando - sin eso, no hay pareja definida todavia.
export function getPlanningMatchPairNumbers(zone = {}, registrations = [], matchLabel = "") {
  const directParts = String(matchLabel || "").match(MATCH_LABEL_REGEX);

  if (directParts) {
    return [directParts[1], directParts[2]];
  }

  if (registrations.length !== 4 || !["G vs G", "P vs P"].includes(matchLabel)) {
    return [];
  }

  const openingMatches = ["1 vs 2", "3 vs 4"].map((openingMatchLabel) => {
    const openingParts = openingMatchLabel.match(MATCH_LABEL_REGEX);
    const openingParticipants = openingParts
      ? [registrations[Number(openingParts[1]) - 1], registrations[Number(openingParts[2]) - 1]]
      : [];
    const winnerId = String(zone.matchSchedules?.[openingMatchLabel]?.result?.winnerRegistrationId || "");
    const winnerIndex = openingParticipants.findIndex(
      (participant) => String(participant?.id || "") === winnerId
    );

    if (!openingParts || winnerIndex < 0) {
      return null;
    }

    return {
      loser: openingParts[winnerIndex === 0 ? 2 : 1],
      winner: openingParts[winnerIndex + 1],
    };
  });

  if (openingMatches.some((entry) => !entry)) {
    return [];
  }

  return matchLabel === "G vs G"
    ? [openingMatches[0].winner, openingMatches[1].winner]
    : [openingMatches[0].loser, openingMatches[1].loser];
}

// Arma una lista PLANA y cronologica de los partidos YA AGENDADOS (con dia y
// horario) de TODAS las categorias pasadas en categoryEntries - antes, el
// resumen de "Nuevas zonas" solo mostraba las zonas de la categoria activa.
// categoryEntries: [{ tournamentId, categoryLabel, categoryColor, zones,
// registrationsById }], con zones en el mismo formato que buildAutoMatchSchedules
// (registrationIds + matchSchedules) y registrationsById como Map u objeto
// plano (ver lookupRegistration). Partidos sin dia/horario cargado no entran
// (no tiene sentido mostrarlos "cronologicamente").
export function buildCrossCategoryMatchSummary(categoryEntries = [], matchDurationMinutes = ZONE_MATCH_DURATION_MINUTES) {
  const rows = [];

  (Array.isArray(categoryEntries) ? categoryEntries : []).forEach((entry) => {
    (Array.isArray(entry?.zones) ? entry.zones : []).forEach((zone) => {
      const zoneRegistrations = (Array.isArray(zone?.registrationIds) ? zone.registrationIds : [])
        .map((pairId) => lookupRegistration(entry?.registrationsById, pairId))
        .filter(Boolean);
      const matchLabels = buildPlanningMatchLabels(zoneRegistrations.length);

      matchLabels.forEach((matchLabel) => {
        const schedule = zone.matchSchedules?.[matchLabel];

        if (!schedule?.dayKey || !schedule?.startTime) {
          return;
        }

        const pairNumbers = getPlanningMatchPairNumbers(zone, zoneRegistrations, matchLabel);
        const pairLabels = pairNumbers
          .map((pairNumber) => zoneRegistrations[Number.parseInt(pairNumber, 10) - 1])
          .filter(Boolean)
          .map((registration) => registration.pairLabel || registration.displayLabel || "Pareja");

        rows.push({
          id: `${entry.tournamentId}-${zone.id}-${matchLabel}`,
          tournamentId: entry.tournamentId || "",
          categoryLabel: entry.categoryLabel || "",
          categoryColor: entry.categoryColor || null,
          zoneLabel: zone.label || "",
          matchupLabel: pairLabels.length === 2 ? pairLabels.join(" vs ") : matchLabel,
          // Las parejas por separado, para poder apilarlas (pareja 1 / vs /
          // pareja 2) en vez de truncar matchupLabel en una sola linea.
          pairALabel: pairLabels[0] || matchLabel,
          pairBLabel: pairLabels[1] || "",
          dayKey: schedule.dayKey,
          startTime: schedule.startTime,
          endMinutes: parseTimeToMinutes(schedule.startTime) + matchDurationMinutes,
          venueId: schedule.venueId || "",
          courtIndex: Number(schedule.courtIndex || 0),
        });
      });
    });
  });

  return rows.sort((first, second) => {
    if (first.dayKey !== second.dayKey) {
      return first.dayKey.localeCompare(second.dayKey, "es");
    }
    return parseTimeToMinutes(first.startTime) - parseTimeToMinutes(second.startTime);
  });
}

// ── Armado automatico (3 niveles, nunca deja un partido sin horario) ─────

// Elige el horario para UN partido, con 3 niveles de prioridad:
//   1. Cancha libre + ambas parejas libres + dentro de su disponibilidad
//      cargada (estricto -> extendido -> doblemente extendido).
//   2. Si no hay ninguno asi: cancha libre + ambas parejas libres, sin
//      importar la disponibilidad cargada.
//   3. Si ni eso existe: el horario que menos choques acumula (puede
//      compartir cancha/horario con otro partido, o hacer jugar 2 partidos
//      superpuestos a la misma pareja).
function pickScheduleSlotForMatch(slots, usedSlotIds, occA, occB, availA, availB, overlaps) {
  const isFree = (slot) => !usedSlotIds.has(slot.id) && !occA.some((u) => overlaps(slot, u)) && !occB.some((u) => overlaps(slot, u));

  const findWithinAvailability = (extensionMinutes) =>
    slots.filter(
      (slot) =>
        isFree(slot) &&
        isPairAvailableForSlot(availA, slot.dayKey, slot.startMinutes, slot.endMinutes, extensionMinutes) &&
        isPairAvailableForSlot(availB, slot.dayKey, slot.startMinutes, slot.endMinutes, extensionMinutes)
    );

  const sortBySameVenuePreferenceThenTime = (candidates) => {
    const allOcc = [...occA, ...occB];
    return [...candidates].sort((a, b) => {
      const aVenue = allOcc.filter((u) => u.venueId === a.venueId).length;
      const bVenue = allOcc.filter((u) => u.venueId === b.venueId).length;
      if (bVenue !== aVenue) return bVenue - aVenue;
      if (a.dayKey !== b.dayKey) return a.dayKey.localeCompare(b.dayKey);
      if (a.startMinutes !== b.startMinutes) return a.startMinutes - b.startMinutes;
      return a.courtIndex - b.courtIndex;
    });
  };

  const strict = findWithinAvailability(0);
  const extended = strict.length ? strict : findWithinAvailability(AVAILABILITY_EXTENSION_MINUTES);
  const ideal = extended.length ? extended : findWithinAvailability(AVAILABILITY_EXTENSION_MINUTES * 2);
  if (ideal.length) {
    return { slot: sortBySameVenuePreferenceThenTime(ideal)[0], issue: "none" };
  }

  const free = slots.filter(isFree);
  if (free.length) {
    return { slot: sortBySameVenuePreferenceThenTime(free)[0], issue: "availability" };
  }

  const conflictScore = (slot) => {
    let score = usedSlotIds.has(slot.id) ? 1 : 0;
    score += occA.filter((u) => overlaps(slot, u)).length;
    score += occB.filter((u) => overlaps(slot, u)).length;
    return score;
  };
  const byLeastConflict = [...slots].sort((a, b) => conflictScore(a) - conflictScore(b));
  return { slot: byLeastConflict[0], issue: "conflict" };
}

// "G vs G" y "P vs P" (los partidos dependientes de una zona de 4) no tienen
// pareja definida todavia -> no se les puede chequear disponibilidad. Pero
// SI se sabe cuando pueden jugarse como muy pronto: recien cuando termino el
// mas tardio de "1 vs 2"/"3 vs 4" (hace falta el resultado de los dos). Se
// busca, en orden de preferencia:
//   1. El horario que arranca EXACTO cuando termina el partido ancla, en la
//      misma sede/cancha (no hace falta cambiar de cancha).
//   2. El horario mas cercano (misma sede/dia) a partir de ese momento, en
//      cualquier cancha libre.
//   3. Si no hay ninguno libre a partir del ancla, el de menos choques
//      entre TODOS los horarios (igual que el nivel 3 de arriba).
// Devuelve null si no hay partido ancla (zona todavia incompleta).
function pickScheduleSlotForDependentMatch(slots, usedSlotIds, anchor) {
  if (!anchor) return null;

  const isFree = (slot) => !usedSlotIds.has(slot.id);

  const sameCourtExact = slots.filter(
    (slot) =>
      isFree(slot) &&
      slot.dayKey === anchor.dayKey &&
      slot.venueId === anchor.venueId &&
      (slot.courtIndex || 0) === anchor.courtIndex &&
      slot.startMinutes === anchor.endMinutes
  );
  if (sameCourtExact.length) {
    return { slot: sameCourtExact[0], issue: "none" };
  }

  const anyCourtAfterAnchor = slots
    .filter((slot) => isFree(slot) && slot.dayKey === anchor.dayKey && slot.startMinutes >= anchor.endMinutes)
    .sort((a, b) => a.startMinutes - b.startMinutes || a.courtIndex - b.courtIndex);
  if (anyCourtAfterAnchor.length) {
    return { slot: anyCourtAfterAnchor[0], issue: "availability" };
  }

  const byLeastConflict = [...slots].sort((a, b) => (usedSlotIds.has(a.id) ? 1 : 0) - (usedSlotIds.has(b.id) ? 1 : 0));
  return { slot: byLeastConflict[0], issue: "conflict" };
}

// Agenda "G vs G" y "P vs P" para una zona de 4 ya resuelta (muta
// matchSchedules y usedSlotIds in-place). Devuelve cuantos de los dos
// quedaron con advertencia (sin ancla, o sin horario ideal a continuacion).
function scheduleDependentZoneMatches(matchSchedules, slots, usedSlotIds, matchDurationMinutes) {
  let needsReview = 0;

  const getAnchorFromSchedule = (matchLabel) => {
    const schedule = matchSchedules[matchLabel];
    if (!schedule?.dayKey || !schedule?.startTime || !schedule?.venueId) return null;
    return {
      dayKey: schedule.dayKey,
      endMinutes: parseTimeToMinutes(schedule.startTime) + matchDurationMinutes,
      venueId: schedule.venueId,
      courtIndex: schedule.courtIndex || 0,
    };
  };

  const scheduleDependent = (matchLabel, anchor) => {
    const picked = pickScheduleSlotForDependentMatch(slots, usedSlotIds, anchor);
    if (!picked) return null;
    if (picked.issue !== "none") needsReview++;

    usedSlotIds.add(picked.slot.id);
    matchSchedules[matchLabel] = {
      ...(matchSchedules[matchLabel] || {}),
      dayKey: picked.slot.dayKey,
      startTime: formatMinutesToTime(picked.slot.startMinutes),
      venueId: picked.slot.venueId,
      courtIndex: picked.slot.courtIndex || 0,
    };
    return getAnchorFromSchedule(matchLabel);
  };

  const anchor1v2 = getAnchorFromSchedule("1 vs 2");
  const anchor3v4 = getAnchorFromSchedule("3 vs 4");
  if (!anchor1v2 && !anchor3v4) return 0;

  const gvgAnchor = anchor1v2 && anchor3v4 ? (anchor1v2.endMinutes >= anchor3v4.endMinutes ? anchor1v2 : anchor3v4) : anchor1v2 || anchor3v4;

  const gvgResultAnchor = scheduleDependent("G vs G", gvgAnchor);
  scheduleDependent("P vs P", gvgResultAnchor);

  return needsReview;
}

const MATCH_LABEL_REGEX = /^(\d+)\s+vs\s+(\d+)$/i;

// Asigna dia/horario/cancha a cada partido numerico de cada zona cruzando
// la disponibilidad real de ambas parejas y evitando que una misma pareja
// juegue 2 partidos superpuestos; despues, en zonas de 4, agenda "G vs G"/
// "P vs P" con scheduleDependentZoneMatches. SIEMPRE asigna un horario a
// cada partido (ver pickScheduleSlotForMatch) - el llamador puede fijarse
// en needsReviewCount para saber cuantos quedaron fuera del caso ideal.
export function buildAutoMatchSchedules(zones, registrationsById, venueSchedules, matchDurationMinutes = ZONE_MATCH_DURATION_MINUTES) {
  const slots = buildZoneMatchSchedulingSlots(venueSchedules, matchDurationMinutes);
  if (!slots.length) return { zones, unassignedCount: 0, needsReviewCount: 0 };

  const usedSlotIds = new Set();
  const pairOccupancy = new Map();
  let needsReviewCount = 0;

  const overlaps = (a, b) => a.dayKey === b.dayKey && a.startMinutes < b.endMinutes && a.endMinutes > b.startMinutes;

  const scheduledZones = zones.map((zone) => {
    const pairCount = zone.registrationIds.length;
    const matchLabels = buildPlanningMatchLabels(pairCount);
    const matchSchedules = { ...(zone.matchSchedules || {}) };

    matchLabels.forEach((matchLabel) => {
      const parts = matchLabel.match(MATCH_LABEL_REGEX);
      if (!parts) return;

      const idA = zone.registrationIds[Number(parts[1]) - 1];
      const idB = zone.registrationIds[Number(parts[2]) - 1];
      if (!idA || !idB) return;

      const availA = registrationsById.get(idA)?.availability || {};
      const availB = registrationsById.get(idB)?.availability || {};
      const occA = pairOccupancy.get(idA) || [];
      const occB = pairOccupancy.get(idB) || [];

      const { slot: chosen, issue } = pickScheduleSlotForMatch(slots, usedSlotIds, occA, occB, availA, availB, overlaps);
      if (issue !== "none") needsReviewCount++;

      usedSlotIds.add(chosen.id);
      pairOccupancy.set(idA, [...occA, chosen]);
      pairOccupancy.set(idB, [...occB, chosen]);

      matchSchedules[matchLabel] = {
        ...(matchSchedules[matchLabel] || {}),
        dayKey: chosen.dayKey,
        startTime: formatMinutesToTime(chosen.startMinutes),
        venueId: chosen.venueId,
        courtIndex: chosen.courtIndex || 0,
      };
    });

    if (matchLabels.includes("G vs G")) {
      needsReviewCount += scheduleDependentZoneMatches(matchSchedules, slots, usedSlotIds, matchDurationMinutes);
    }

    return { ...zone, matchSchedules };
  });

  return { zones: scheduledZones, unassignedCount: 0, needsReviewCount };
}

// Equivalente a buildAutoMatchSchedules, pero para eventos multi-categoria:
// en vez de asignar los partidos zona por zona en el orden en que vienen,
// junta TODOS los partidos de TODAS las categorias del evento en una sola
// bolsa y los ordena por disponibilidad mas restringida primero, para que
// ninguna categoria se quede sin cancha por haber sido procesada despues.
// Cada zona debe venir con un campo __tournamentId que identifique a que
// torneo/categoria pertenece, para poder separar el resultado por categoria
// al guardar.
export function buildAutoMatchSchedulesAcrossZones(zones, registrationsById, venueSchedules, matchDurationMinutes = ZONE_MATCH_DURATION_MINUTES) {
  const slots = buildZoneMatchSchedulingSlots(venueSchedules, matchDurationMinutes);
  if (!slots.length) return { zones, unassignedCount: 0, needsReviewCount: 0 };

  const usedSlotIds = new Set();
  const pairOccupancy = new Map();
  let needsReviewCount = 0;

  const overlaps = (a, b) => a.dayKey === b.dayKey && a.startMinutes < b.endMinutes && a.endMinutes > b.startMinutes;

  const pendingMatches = [];
  zones.forEach((zone) => {
    const matchLabels = buildPlanningMatchLabels(zone.registrationIds.length);
    matchLabels.forEach((matchLabel) => {
      const parts = matchLabel.match(MATCH_LABEL_REGEX);
      if (!parts) return;
      const idA = zone.registrationIds[Number(parts[1]) - 1];
      const idB = zone.registrationIds[Number(parts[2]) - 1];
      if (!idA || !idB) return;
      pendingMatches.push({ zone, matchLabel, idA, idB });
    });
  });

  const restrictionScore = ({ idA, idB }) => {
    const minsA = getTotalAvailabilityMinutes(registrationsById.get(idA)?.availability || {});
    const minsB = getTotalAvailabilityMinutes(registrationsById.get(idB)?.availability || {});
    // Sin disponibilidad cargada = flexible (puede jugar cuando sea), se procesa al final
    return Math.min(minsA || Infinity, minsB || Infinity);
  };

  pendingMatches.sort((a, b) => restrictionScore(a) - restrictionScore(b));

  const matchSchedulesByZoneKey = new Map();

  pendingMatches.forEach(({ zone, matchLabel, idA, idB }) => {
    const availA = registrationsById.get(idA)?.availability || {};
    const availB = registrationsById.get(idB)?.availability || {};
    const occA = pairOccupancy.get(idA) || [];
    const occB = pairOccupancy.get(idB) || [];

    const { slot: chosen, issue } = pickScheduleSlotForMatch(slots, usedSlotIds, occA, occB, availA, availB, overlaps);
    if (issue !== "none") needsReviewCount++;

    usedSlotIds.add(chosen.id);
    pairOccupancy.set(idA, [...occA, chosen]);
    pairOccupancy.set(idB, [...occB, chosen]);

    const zoneKey = `${zone.__tournamentId}:${zone.id}`;
    if (!matchSchedulesByZoneKey.has(zoneKey)) {
      matchSchedulesByZoneKey.set(zoneKey, { ...(zone.matchSchedules || {}) });
    }
    matchSchedulesByZoneKey.get(zoneKey)[matchLabel] = {
      dayKey: chosen.dayKey,
      startTime: formatMinutesToTime(chosen.startMinutes),
      venueId: chosen.venueId,
      courtIndex: chosen.courtIndex || 0,
    };
  });

  // Segunda pasada, zona por zona: en las zonas de 4, "1 vs 2" y "3 vs 4" ya
  // tienen horario (pasada anterior) -> ahora se puede agendar "G vs G"/"P
  // vs P" aunque todavia no haya pareja definida.
  zones.forEach((zone) => {
    const matchLabels = buildPlanningMatchLabels(zone.registrationIds.length);
    if (!matchLabels.includes("G vs G")) return;
    const zoneKey = `${zone.__tournamentId}:${zone.id}`;
    const matchSchedules = matchSchedulesByZoneKey.get(zoneKey) || { ...(zone.matchSchedules || {}) };
    needsReviewCount += scheduleDependentZoneMatches(matchSchedules, slots, usedSlotIds, matchDurationMinutes);
    matchSchedulesByZoneKey.set(zoneKey, matchSchedules);
  });

  const scheduledZones = zones.map((zone) => {
    const zoneKey = `${zone.__tournamentId}:${zone.id}`;
    return { ...zone, matchSchedules: matchSchedulesByZoneKey.get(zoneKey) || zone.matchSchedules || {} };
  });

  return { zones: scheduledZones, unassignedCount: 0, needsReviewCount };
}
