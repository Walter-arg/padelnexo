// Funciones puras compartidas para el vinculo automatico de inscripciones
// por link (torneos y ligas) con una cuenta de la app por email verificado.
// Usadas por publicTournamentRegistration.js / publicLeagueRegistration.js
// (para guardar los campos indexables) y por linkVerifiedEmailRegistrations.js
// (para decidir que vincular). Sin dependencias de Firebase: se testean con
// node --test sin mockear nada.

function normalizeEmailLower(value) {
  return String(value || "").trim().toLowerCase();
}

// playerEmailsLower / pendingLinkEmailsLower son arrays de emails en
// minuscula, sin duplicados, usados con "array-contains" para encontrar
// candidatos a vincular sin tener que recorrer toda la coleccion.
function buildEmailsLowerArray(...emails) {
  return [...new Set(emails.map(normalizeEmailLower).filter(Boolean))];
}

// Que campos de una inscripcion de torneo (tournaments/{id}/registrations)
// hay que actualizar para vincularla a esta cuenta, sin pisar un player1Id/
// player2Id que ya tenga otro usuario (idempotente: en una segunda corrida
// no vuelve a tocar nada).
function resolveTournamentRegistrationLinkUpdates(registration = {}, emailLower, uid) {
  const updates = {};

  if (!registration.player1Id && normalizeEmailLower(registration.player1Email) === emailLower) {
    updates.player1Id = uid;
  }

  if (!registration.player2Id && normalizeEmailLower(registration.player2Email) === emailLower) {
    updates.player2Id = uid;
  }

  return updates;
}

// Idem para una leagueRegistrationRequest (requester/partner).
function resolveLeagueRequestLinkUpdates(request = {}, emailLower, uid) {
  const updates = {};

  if (
    request?.requester &&
    !request.requester.linkedUserId &&
    normalizeEmailLower(request.requester.email) === emailLower
  ) {
    updates["requester.linkedUserId"] = uid;
    updates["requester.id"] = uid;
  }

  if (
    request?.partner &&
    !request.partner.linkedUserId &&
    normalizeEmailLower(request.partner.email) === emailLower
  ) {
    updates["partner.linkedUserId"] = uid;
    updates["partner.id"] = uid;
  }

  return updates;
}

// El email por jugador "pendiente de vincular" dentro de league.players
// (jugadores guest con email, sin linkedUserId). Se recalcula entero cada
// vez que se escribe el array de jugadores (updateLeaguePlayers en la app,
// persistPlayers en la web, y la transaccion de alta automatica por link),
// asi el indice nunca puede quedar desincronizado del array real.
function computePendingLinkEmailsLower(players = []) {
  return buildEmailsLowerArray(
    ...(Array.isArray(players) ? players : [])
      .filter((player) => !player?.linkedUserId)
      .map((player) => player?.email)
  );
}

// Vincula, dentro del array de players de UNA liga, a todos los guest sin
// cuenta cuyo email (normalizado) coincida. Devuelve el array nuevo y si
// cambio algo, para poder decidir si hace falta escribir.
function relinkLeaguePlayers(players = [], emailLower, uid) {
  let changed = false;

  const nextPlayers = (Array.isArray(players) ? players : []).map((player) => {
    if (!player?.linkedUserId && normalizeEmailLower(player?.email) === emailLower) {
      changed = true;
      return { ...player, id: `registered-${uid}`, type: "registered", linkedUserId: uid };
    }

    return player;
  });

  return { players: nextPlayers, changed };
}

module.exports = {
  normalizeEmailLower,
  buildEmailsLowerArray,
  resolveTournamentRegistrationLinkUpdates,
  resolveLeagueRequestLinkUpdates,
  computePendingLinkEmailsLower,
  relinkLeaguePlayers,
};
