// Helper puro para los selectores de hora ("DateTimePicker" nativo) usados en
// varias pantallas (CreateLeagueScreen.js por ahora; LeagueFixtureScreen.js,
// TournamentFixtureScreen.js y TournamentZonePlanningScreen.js tienen cada
// una su propia copia de estas mismas dos funciones, pendiente de migrar
// aca). No importa react-native ni Firestore a proposito, para poder
// testearlo con node --test sin el runtime de Expo.
//
// Tests: src/utils/__tests__/timeOfDay.test.js.

const TIME_VALUE_REGEX = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function isValidTimeValue(value = "") {
  return TIME_VALUE_REGEX.test(String(value ?? "").trim());
}

// Arma un Date (hoy, a la hora indicada) a partir de un string "HH:mm". Si el
// valor es vacio, undefined, o no tiene ese formato exacto (por ejemplo un
// string en formato de 12 horas tipo "9:00 p. m." que haya quedado guardado
// por error), usa `fallback` ("19:00" salvo que se pase otro) en vez de
// dejarlo pasar: nunca devuelve una fecha invalida ("Invalid Date") ni una
// fecha armada con partes sin sentido.
export function buildDateFromTime(value = "", fallback = "19:00") {
  const normalizedValue = isValidTimeValue(value) ? String(value).trim() : fallback;
  const [hours, minutes] = normalizedValue.split(":").map((part) => Number.parseInt(part, 10));
  const nextDate = new Date();
  nextDate.setHours(hours, minutes, 0, 0);
  return nextDate;
}

// Arma "HH:mm" a mano con getHours/getMinutes (hora LOCAL del dispositivo,
// nunca toLocaleTimeString/Intl ni getUTCHours/toISOString): asi el formato
// de 12 o 24 horas que tenga configurado el telefono, o su idioma, nunca
// afecta el string que se guarda. Si `date` no es una fecha valida, devuelve
// "" en vez de "NaN:NaN", para que isValidTimeValue lo rechace y el llamador
// pueda usar su propio fallback.
export function formatTimeValue(date) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
    return "";
  }
  const hours = String(date.getHours()).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");
  return `${hours}:${minutes}`;
}

// @react-native-community/datetimepicker puede, por una condicion de carrera
// conocida del lado nativo en iOS (mas probable cuanto mas pesada es la
// pantalla que lo contiene, porque cada tick del "spinner" dispara un
// re-render completo), llamar a onChange con una fecha "epoch" (1-ene-1970
// 00:00 UTC) en vez de la hora que el usuario realmente eligio. Un objeto
// Date siempre es "truthy" sin importar que timestamp representa, asi que un
// chequeo del tipo `if (!selectedDate) return` NO detecta este caso: la
// fecha epoch se guardaba como si fuera una seleccion valida.
//
// En Argentina (UTC-3), epoch en hora LOCAL son las 21:00 del 31/12/1969 -
// por eso el selector de horario de Crear Liga parecia "pegado" en 21:00
// (avanzaba un par de horas con el dedo y volvia): una vez que una de estas
// fechas epoch espureas se guardaba como "21:00" (un string valido, no
// distinguible de una hora cargada a proposito), cualquier reconstruccion
// posterior via buildDateFromTime la reproducia fielmente.
export function isSuspiciousEpochDate(date) {
  return date instanceof Date && !Number.isNaN(date.getTime()) && date.getTime() === 0;
}
