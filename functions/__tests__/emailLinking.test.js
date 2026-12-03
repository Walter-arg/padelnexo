const assert = require("node:assert/strict");
const { test } = require("node:test");

const {
  normalizeEmailLower,
  buildEmailsLowerArray,
  resolveTournamentRegistrationLinkUpdates,
  resolveLeagueRequestLinkUpdates,
  computePendingLinkEmailsLower,
  relinkLeaguePlayers,
} = require("../emailLinking");

test("normalizeEmailLower: recorta espacios y pasa a minusculas", () => {
  assert.equal(normalizeEmailLower("  Ana@Gmail.com "), "ana@gmail.com");
  assert.equal(normalizeEmailLower(""), "");
  assert.equal(normalizeEmailLower(undefined), "");
});

test("buildEmailsLowerArray: normaliza, filtra vacios y deduplica", () => {
  const result = buildEmailsLowerArray("Ana@Gmail.com", "", "ANA@gmail.com", "luz@test.com");
  assert.deepEqual(result, ["ana@gmail.com", "luz@test.com"]);
});

test("resolveTournamentRegistrationLinkUpdates: vincula player1 si el email coincide y no tiene player1Id", () => {
  const updates = resolveTournamentRegistrationLinkUpdates(
    { player1Email: "ana@gmail.com", player1Id: "", player2Email: "luz@test.com", player2Id: "" },
    "ana@gmail.com",
    "uid-1"
  );
  assert.deepEqual(updates, { player1Id: "uid-1" });
});

test("resolveTournamentRegistrationLinkUpdates: no pisa un player1Id que ya tiene otro usuario", () => {
  const updates = resolveTournamentRegistrationLinkUpdates(
    { player1Email: "ana@gmail.com", player1Id: "uid-otro", player2Email: "", player2Id: "" },
    "ana@gmail.com",
    "uid-1"
  );
  assert.deepEqual(updates, {});
});

test("resolveTournamentRegistrationLinkUpdates: vincula player1 y player2 si ambos usaron el mismo email sin cuenta", () => {
  const updates = resolveTournamentRegistrationLinkUpdates(
    { player1Email: "ana@gmail.com", player1Id: "", player2Email: "ana@gmail.com", player2Id: "" },
    "ana@gmail.com",
    "uid-1"
  );
  assert.deepEqual(updates, { player1Id: "uid-1", player2Id: "uid-1" });
});

test("resolveLeagueRequestLinkUpdates: vincula al requester", () => {
  const updates = resolveLeagueRequestLinkUpdates(
    { requester: { email: "ana@gmail.com", linkedUserId: "" } },
    "ana@gmail.com",
    "uid-1"
  );
  assert.deepEqual(updates, { "requester.linkedUserId": "uid-1", "requester.id": "uid-1" });
});

test("resolveLeagueRequestLinkUpdates: no toca al partner si ya tiene linkedUserId", () => {
  const updates = resolveLeagueRequestLinkUpdates(
    {
      requester: { email: "otro@gmail.com", linkedUserId: "" },
      partner: { email: "ana@gmail.com", linkedUserId: "uid-otro" },
    },
    "ana@gmail.com",
    "uid-1"
  );
  assert.deepEqual(updates, {});
});

test("computePendingLinkEmailsLower: solo guest (sin linkedUserId) con email", () => {
  const result = computePendingLinkEmailsLower([
    { email: "ana@gmail.com", linkedUserId: "" },
    { email: "luz@test.com", linkedUserId: "uid-1" },
    { email: "", linkedUserId: "" },
  ]);
  assert.deepEqual(result, ["ana@gmail.com"]);
});

test("relinkLeaguePlayers: vincula los guest cuyo email coincide, sin tocar al resto", () => {
  const { players, changed } = relinkLeaguePlayers(
    [
      { id: "guest-1", type: "guest", email: "ana@gmail.com", linkedUserId: "" },
      { id: "registered-xyz", type: "registered", email: "", linkedUserId: "xyz" },
    ],
    "ana@gmail.com",
    "uid-1"
  );

  assert.equal(changed, true);
  assert.equal(players[0].linkedUserId, "uid-1");
  assert.equal(players[0].type, "registered");
  assert.equal(players[0].id, "registered-uid-1");
  assert.equal(players[1].linkedUserId, "xyz");
});

test("relinkLeaguePlayers: idempotente, la segunda vez no cambia nada", () => {
  const first = relinkLeaguePlayers(
    [{ id: "guest-1", type: "guest", email: "ana@gmail.com", linkedUserId: "" }],
    "ana@gmail.com",
    "uid-1"
  );
  const second = relinkLeaguePlayers(first.players, "ana@gmail.com", "uid-1");
  assert.equal(second.changed, false);
});
