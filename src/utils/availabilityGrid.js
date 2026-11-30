// GEMELO: D:\PROYECTO-APP\padelnexo-web\lib\availabilityGrid.ts (version
// web, TypeScript, solo las dos funciones que hacian falta para igualar la
// grilla: getHourColumnsForDay con huecos y formatHourRangeLabel - el resto
// de ese archivo son helpers de disponibilidad/colores que la app ya tiene
// resueltos de otra forma dentro de TournamentZonePlanningScreen.js).
// Cualquier cambio de regla aca tiene que replicarse tambien alla.
// Tests: src/utils/__tests__/availabilityGrid.test.js <-> lib/__tests__/availabilityGrid.test.ts.
//
// Puro: no importa React Native ni Firestore, para poder testearlo con
// node --test. Usa su propia copia minima de parseTimeToMinutes (igual que
// el archivo gemelo web) para no depender de zoneScheduling.js.

function parseTimeToMinutes(value = "") {
  const [hour = "0", minute = "0"] = String(value || "").split(":");
  return Number.parseInt(hour, 10) * 60 + Number.parseInt(minute, 10);
}

// Columnas de hora de la grilla: salen de la disponibilidad de sedes
// configurada para el dia elegido (no de un rango fijo). Si hay mas de una
// franja sin pisarse, se toma el rango que va desde la mas temprana a la mas
// tardia; las horas intermedias que caen en un hueco entre dos franjas (ej.
// 12-16 el sabado si hay 08-12 y 16-00) quedan igual como columna, pero con
// covered=false para que la grilla las marque como "sin cancha".
export function getHourColumnsForDay(venueSchedules = [], dayKey = "") {
  const daySchedules = (Array.isArray(venueSchedules) ? venueSchedules : []).filter((schedule) => schedule.dayKey === dayKey);
  if (!daySchedules.length) return [];

  // "00:00" como fin de franja significa "hasta la medianoche" (fin del
  // mismo dia): tomado literal (minuto 0) una franja que termina a
  // medianoche colapsaba a una sola columna en vez de cubrir todo el rango.
  const ranges = daySchedules.map((schedule) => ({
    from: parseTimeToMinutes(schedule.from),
    to: schedule.to === "00:00" ? 24 * 60 : parseTimeToMinutes(schedule.to),
  }));

  const minFrom = Math.min(...ranges.map((range) => range.from));
  const maxTo = Math.max(...ranges.map((range) => range.to));
  const startHour = Math.floor(minFrom / 60);
  const endHour = Math.max(startHour + 1, Math.ceil(maxTo / 60));
  const columns = [];

  for (let hour = startHour; hour < endHour; hour += 1) {
    const hourStart = hour * 60;
    const normalizedHour = ((hour % 24) + 24) % 24;
    const covered = ranges.some((range) => hourStart < range.to && hourStart + 60 > range.from);
    columns.push({ minutes: hourStart, label: `${String(normalizedHour).padStart(2, "0")}:00`, covered });
  }

  return columns;
}

// "07–08" en vez de "07:00": cada columna de la grilla es UNA HORA COMPLETA
// (de la hora marcada a la siguiente), y "07:00" solo, sin mas contexto, se
// presta a pensar que es un instante puntual en vez de todo el rango. La
// ultima columna del dia se ve como "23–00", dejando claro que el dia llega
// hasta la medianoche.
export function formatHourRangeLabel(minutes) {
  const hour = Math.floor(minutes / 60) % 24;
  const nextHour = (hour + 1) % 24;
  return `${String(hour).padStart(2, "0")}–${String(nextHour).padStart(2, "0")}`;
}

// Antes, en la grilla, el id de una pareja sola alcanzaba para identificarla
// porque solo se podia pintar/seleccionar la categoria activa. Para poder
// editar cualquier categoria del evento desde la misma pantalla hace falta
// una clave compuesta (dos categorias distintas podrian, en teoria, tener
// el mismo id de registracion si se llegaran a comparar mal).
export function buildPairSelectionKey(tournamentId, registrationId) {
  return `${tournamentId}::${registrationId}`;
}

export function parsePairSelectionKey(key) {
  const [tournamentId, registrationId] = String(key || "").split("::");
  return { tournamentId: tournamentId || "", registrationId: registrationId || "" };
}
