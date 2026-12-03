// GEMELO de computePendingLinkEmailsLower en functions/emailLinking.js (y de
// su copia en la web, lib/leaguePlayerEmailIndex.ts). Los 3 tienen que
// quedar iguales: si cambia uno, revisar los otros dos.
//
// pendingLinkEmailsLower es el indice (top-level, en el doc de la liga) de
// los emails de jugadores "guest" (sin linkedUserId) todavia sin vincular a
// una cuenta, para poder encontrar con un query indexado ("array-contains")
// que ligas tienen un jugador pendiente de vincular por un email dado, sin
// recorrer todas las ligas (linkVerifiedEmailRegistrations.js, punto 10).
//
// Se recalcula ENTERO cada vez que se escribe league.players (nunca con
// arrayUnion/arrayRemove sueltos), para que nunca pueda desincronizarse del
// array real.
export function computePendingLinkEmailsLower(players = []) {
  const emails = new Set();

  (Array.isArray(players) ? players : []).forEach((player) => {
    const email = String(player?.email || "").trim().toLowerCase();

    if (email && !player?.linkedUserId) {
      emails.add(email);
    }
  });

  return [...emails];
}
