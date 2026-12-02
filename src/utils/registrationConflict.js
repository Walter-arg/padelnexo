// Dado un registro ya existente que choca (mismo jugador en 2 lugares) y el
// set de ids que estamos validando, devuelve el nombre del jugador en
// conflicto, para poder decir en el error QUIEN es (no solo que "alguien" lo
// esta).
export function getConflictingPlayerName(registration = {}, playerIdsToCheck) {
  if (registration.player1Id && playerIdsToCheck.has(registration.player1Id)) {
    return registration.player1Name || "";
  }
  if (registration.player2Id && playerIdsToCheck.has(registration.player2Id)) {
    return registration.player2Name || "";
  }
  return "";
}
