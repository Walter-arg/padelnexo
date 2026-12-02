// Deliberadamente SIN imports (ni siquiera de leaguesService.js): este
// archivo se testea con node --test sin transformar nada mas que a si mismo
// (ver src/utils/__tests__/leagueShareMessage.test.js), asi que no puede
// depender de un modulo que use import/export de Firebase. DAY_LABELS y el
// armado del horario son una copia deliberada de buildScheduleLabel en
// src/services/leaguesService.js (y de su equivalente en
// functions/publicLeagueRegistration.js) - si cambia uno, revisar los otros
// dos.
const DAY_LABELS = {
  monday: "Lunes",
  tuesday: "Martes",
  wednesday: "Miercoles",
  thursday: "Jueves",
  friday: "Viernes",
  saturday: "Sabado",
  sunday: "Domingo",
};

function buildScheduleLabel(scheduleConfig = {}) {
  const timeSlots = Array.isArray(scheduleConfig?.timeSlots)
    ? scheduleConfig.timeSlots.filter(Boolean)
    : [];
  const timeLabel = timeSlots.join(" / ");

  if (scheduleConfig?.mode === "weekly_coordination") {
    return timeLabel ? `A coordinar - ${timeLabel}` : "A coordinar semana a semana";
  }

  const dayLabel = DAY_LABELS[scheduleConfig?.dayKey] || "Dia a definir";
  return timeLabel ? `${dayLabel} ${timeLabel}` : dayLabel;
}

// Mensaje de WhatsApp para compartir el link publico de inscripcion de una
// liga (boton "Compartir link de inscripcion" en LeaguePlayersScreen.js),
// con el mismo patron que el link de torneos (handleShareRegistrationLink en
// TournamentRegistrationsScreen.js).
export function buildLeagueShareMessage(league = {}, registrationUrl = "") {
  const teamTypeLabel = league?.teamType === "individual" ? "Individual" : "En pareja";
  const categoryLabel = league?.categoria || "Libre";
  const scheduleLabel = buildScheduleLabel(league?.scheduleConfig || {});
  const venueLabel = league?.complejoNombre || "";

  const lines = [
    `Inscribite a la liga "${league?.nombre || "la liga"}" en PadelNexo:`,
    `${teamTypeLabel} - ${categoryLabel}`,
    scheduleLabel,
  ];

  if (venueLabel) {
    lines.push(venueLabel);
  }

  lines.push(registrationUrl);

  return lines.join("\n");
}
