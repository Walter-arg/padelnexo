const assert = require("node:assert/strict");
const { test } = require("node:test");

const {
  resolveTournamentOpenState,
  isTournamentRegistrationOpenStatus,
} = require("../publicTournamentRegistration");

test("resolveTournamentOpenState: 'published' (inscripciones cerradas por defecto) no esta abierto", () => {
  const result = resolveTournamentOpenState({ status: "published", maxPairs: 24 }, 0);
  assert.equal(result.open, false);
  assert.equal(result.reason, "not_open_yet");
});

test("resolveTournamentOpenState: 'registration_open' esta abierto si no hay cupo lleno", () => {
  const result = resolveTournamentOpenState({ status: "registration_open", maxPairs: 24 }, 10);
  assert.equal(result.open, true);
  assert.equal(result.reason, "");
});

test("resolveTournamentOpenState: 'registration_open' pero con cupo lleno da reason 'full'", () => {
  const result = resolveTournamentOpenState({ status: "registration_open", maxPairs: 8 }, 8);
  assert.equal(result.open, false);
  assert.equal(result.reason, "full");
});

test("resolveTournamentOpenState: otros estados (draft, registration_closed, finished, cancelled) dan reason 'closed'", () => {
  for (const status of ["draft", "registration_closed", "building", "in_progress", "finished", "cancelled"]) {
    const result = resolveTournamentOpenState({ status, maxPairs: 24 }, 0);
    assert.equal(result.open, false, `status ${status} deberia estar cerrado`);
    assert.equal(result.reason, "closed", `status ${status} deberia dar reason "closed"`);
  }
});

test("resolveTournamentOpenState: sin maxPairs cargado (0) nunca da 'full'", () => {
  const result = resolveTournamentOpenState({ status: "registration_open", maxPairs: 0 }, 999);
  assert.equal(result.open, true);
  assert.equal(result.reason, "");
});

test("isTournamentRegistrationOpenStatus: solo 'registration_open' es true", () => {
  assert.equal(isTournamentRegistrationOpenStatus("registration_open"), true);
  assert.equal(isTournamentRegistrationOpenStatus("published"), false);
  assert.equal(isTournamentRegistrationOpenStatus(""), false);
  assert.equal(isTournamentRegistrationOpenStatus(undefined), false);
});
