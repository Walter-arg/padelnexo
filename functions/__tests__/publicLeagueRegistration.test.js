const assert = require("node:assert/strict");
const { test } = require("node:test");

const {
  isLeagueRegistrationOpen,
  isManualApprovalEnabled,
  buildScheduleLabel,
  validatePublicLeaguePlayers,
  findPublicLeagueDuplicate,
  buildPublicLeagueInfo,
  sanitizeFixtureForPublic,
  sanitizePlayerForPublic,
} = require("../publicLeagueRegistration");

test("isLeagueRegistrationOpen: false si la liga no esta activa, aunque el link este abierto", () => {
  const league = { status: "archived", publicLinkConfig: { registrationEnabled: true } };
  assert.equal(isLeagueRegistrationOpen(league), false);
});

test("isLeagueRegistrationOpen: false por defecto (el link nace cerrado)", () => {
  const league = { status: "active", publicLinkConfig: {} };
  assert.equal(isLeagueRegistrationOpen(league), false);
});

test("isLeagueRegistrationOpen: true solo si activa Y el interruptor esta prendido", () => {
  const league = { status: "active", publicLinkConfig: { registrationEnabled: true } };
  assert.equal(isLeagueRegistrationOpen(league), true);
});

test("isManualApprovalEnabled: default true (manual) si no esta cargado", () => {
  assert.equal(isManualApprovalEnabled({ publicLinkConfig: {} }), true);
  assert.equal(isManualApprovalEnabled({ publicLinkConfig: { manualApproval: false } }), false);
});

test("buildScheduleLabel: dia fijo con horarios", () => {
  const label = buildScheduleLabel({ mode: "fixed_day", dayKey: "tuesday", timeSlots: ["19:00", "20:30"] });
  assert.equal(label, "Martes 19:00 / 20:30");
});

test("buildScheduleLabel: coordinacion semanal", () => {
  assert.equal(buildScheduleLabel({ mode: "weekly_coordination", timeSlots: [] }), "A coordinar semana a semana");
});

test("validatePublicLeaguePlayers: individual exige nombre, apellido y telefono", () => {
  const result = validatePublicLeaguePlayers({
    teamType: "individual",
    requireCategory: false,
    player1: { nombre: "", apellido: "", telefono: "" },
    player2: null,
  });
  assert.equal(result.valid, false);
});

test("validatePublicLeaguePlayers: pareja - alcanza con el telefono de uno de los dos", () => {
  const result = validatePublicLeaguePlayers({
    teamType: "pair",
    requireCategory: false,
    player1: { nombre: "Ana", apellido: "Diaz", telefono: "" },
    player2: { nombre: "Luz", apellido: "Perez", telefono: "1122334455" },
  });
  assert.equal(result.valid, true);
});

test("validatePublicLeaguePlayers: pareja sin ningun telefono cargado falla", () => {
  const result = validatePublicLeaguePlayers({
    teamType: "pair",
    requireCategory: false,
    player1: { nombre: "Ana", apellido: "Diaz", telefono: "" },
    player2: { nombre: "Luz", apellido: "Perez", telefono: "" },
  });
  assert.equal(result.valid, false);
  assert.match(result.error, /telefono/);
});

test("validatePublicLeaguePlayers: liga 'suma' exige categoria de cada jugador", () => {
  const result = validatePublicLeaguePlayers({
    teamType: "pair",
    requireCategory: true,
    player1: { nombre: "Ana", apellido: "Diaz", telefono: "123", categoria: "6ta" },
    player2: { nombre: "Luz", apellido: "Perez", telefono: "", categoria: "" },
  });
  assert.equal(result.valid, false);
});

test("findPublicLeagueDuplicate: individual - mismo telefono normalizado ya inscripto", () => {
  const result = findPublicLeagueDuplicate({
    teamType: "individual",
    player1: { nombre: "Juan", apellido: "Lopez", telefono: "11 2233-4455" },
    players: [{ nombre: "Juan", apellido: "Lopez", telefono: "1122334455" }],
  });
  assert.equal(result.duplicate, true);
  assert.equal(result.reason, "already_registered");
});

test("findPublicLeagueDuplicate: individual - mismo telefono con una solicitud pendiente", () => {
  const result = findPublicLeagueDuplicate({
    teamType: "individual",
    player1: { nombre: "Juan", apellido: "Lopez", telefono: "1122334455" },
    pendingRequests: [
      { status: "pending", requester: { nombre: "Juan", apellido: "Lopez", telefono: "1122334455" } },
    ],
  });
  assert.equal(result.duplicate, true);
  assert.equal(result.reason, "pending_request");
});

test("findPublicLeagueDuplicate: individual - sin telefono cargado, usa el nombre como respaldo", () => {
  const result = findPublicLeagueDuplicate({
    teamType: "individual",
    player1: { nombre: "Juan", apellido: "Lopez", telefono: "" },
    players: [{ nombre: "Juan", apellido: "Lopez", telefono: "" }],
  });
  assert.equal(result.duplicate, true);
});

test("findPublicLeagueDuplicate: individual - sin coincidencia no marca duplicado", () => {
  const result = findPublicLeagueDuplicate({
    teamType: "individual",
    player1: { nombre: "Juan", apellido: "Lopez", telefono: "1122334455" },
    players: [{ nombre: "Pedro", apellido: "Diaz", telefono: "1199998888" }],
  });
  assert.equal(result.duplicate, false);
});

test("findPublicLeagueDuplicate: pareja - mismo par de nombres ya inscripto", () => {
  const result = findPublicLeagueDuplicate({
    teamType: "pair",
    player1: { nombre: "Ana", apellido: "Diaz" },
    player2: { nombre: "Luz", apellido: "Perez" },
    players: [
      { nombre: "Ana", apellido: "Diaz", pairNumber: 1 },
      { nombre: "Luz", apellido: "Perez", pairNumber: 1 },
    ],
  });
  assert.equal(result.duplicate, true);
  assert.equal(result.reason, "already_registered");
});

test("findPublicLeagueDuplicate: pareja - misma pareja con una solicitud pendiente", () => {
  const result = findPublicLeagueDuplicate({
    teamType: "pair",
    player1: { nombre: "Ana", apellido: "Diaz" },
    player2: { nombre: "Luz", apellido: "Perez" },
    pendingRequests: [
      {
        status: "awaiting_partner",
        requester: { nombre: "Ana", apellido: "Diaz" },
        partner: { nombre: "Luz", apellido: "Perez" },
      },
    ],
  });
  assert.equal(result.duplicate, true);
  assert.equal(result.reason, "pending_request");
});

test("findPublicLeagueDuplicate: pareja - una solicitud rechazada no cuenta como duplicado", () => {
  const result = findPublicLeagueDuplicate({
    teamType: "pair",
    player1: { nombre: "Ana", apellido: "Diaz" },
    player2: { nombre: "Luz", apellido: "Perez" },
    pendingRequests: [
      {
        status: "rejected",
        requester: { nombre: "Ana", apellido: "Diaz" },
        partner: { nombre: "Luz", apellido: "Perez" },
      },
    ],
  });
  assert.equal(result.duplicate, false);
});

test("buildPublicLeagueInfo: liga cerrada da open:false y reason 'closed'", () => {
  const info = buildPublicLeagueInfo("liga-1", {
    nombre: "Liga Test",
    status: "active",
    publicLinkConfig: { registrationEnabled: false },
  });
  assert.equal(info.open, false);
  assert.equal(info.reason, "closed");
});

test("buildPublicLeagueInfo: liga abierta da open:true", () => {
  const info = buildPublicLeagueInfo("liga-1", {
    nombre: "Liga Test",
    teamType: "individual",
    status: "active",
    publicLinkConfig: { registrationEnabled: true },
  });
  assert.equal(info.open, true);
  assert.equal(info.teamType, "individual");
});

test("buildPublicLeagueInfo: sin followEnabled no devuelve fixture ni jugadores (punto 11)", () => {
  const info = buildPublicLeagueInfo("liga-1", {
    nombre: "Liga Test",
    status: "active",
    publicLinkConfig: { followEnabled: false },
    players: [{ id: "p1", nombre: "Ana", telefono: "1122334455", email: "ana@gmail.com" }],
    fixture: { rounds: [] },
  });
  assert.equal(info.followEnabled, false);
  assert.equal(info.fixture, undefined);
  assert.equal(info.players, undefined);
  assert.equal(info.scoringSettings, undefined);
});

test("buildPublicLeagueInfo: con followEnabled devuelve jugadores y fixture SIN telefono ni email", () => {
  const info = buildPublicLeagueInfo("liga-1", {
    nombre: "Liga Test",
    status: "active",
    teamType: "pair",
    publicLinkConfig: { followEnabled: true },
    players: [
      { id: "p1", nombre: "Ana", apellido: "Diaz", telefono: "1122334455", email: "ana@gmail.com", pairNumber: 1 },
    ],
    fixture: {
      rounds: [
        {
          id: "r1",
          matches: [
            {
              id: "m1",
              teamA: { id: "team-A", players: [{ id: "p1", nombre: "Ana", telefono: "1122334455", email: "ana@gmail.com" }] },
              teamB: { id: "team-B", players: [] },
              result: { winner: "teamA", sets: [] },
            },
          ],
        },
      ],
    },
  });

  assert.equal(info.followEnabled, true);
  assert.equal(info.players[0].nombre, "Ana");
  assert.equal(info.players[0].telefono, undefined);
  assert.equal(info.players[0].email, undefined);
  assert.equal(info.fixture.rounds[0].matches[0].teamA.players[0].telefono, undefined);
  assert.equal(info.fixture.rounds[0].matches[0].teamA.players[0].email, undefined);

  // Chequeo extra: ningun valor serializado contiene el telefono/email originales.
  const serialized = JSON.stringify(info);
  assert.doesNotMatch(serialized, /1122334455/);
  assert.doesNotMatch(serialized, /ana@gmail\.com/);
});

test("sanitizePlayerForPublic: nunca incluye telefono/email aunque el objeto original los tenga", () => {
  const sanitized = sanitizePlayerForPublic({
    id: "p1",
    nombre: "Ana",
    apellido: "Diaz",
    telefono: "1122334455",
    email: "ana@gmail.com",
    categoria: "6ta",
  });
  assert.deepEqual(Object.keys(sanitized).sort(), [
    "apellido",
    "categoria",
    "id",
    "ladoJuego",
    "nombre",
    "pairNumber",
    "sexo",
  ]);
});

test("sanitizeFixtureForPublic: preserva resultados y horarios", () => {
  const fixture = sanitizeFixtureForPublic({
    rounds: [
      {
        id: "r1",
        title: "Fecha 1",
        matches: [
          {
            id: "m1",
            timeSlot: "19:00",
            teamA: { id: "team-A", label: "A", players: [] },
            teamB: { id: "team-B", label: "B", players: [] },
            result: { winner: "teamA", sets: [{ own: "6", rival: "2" }] },
          },
        ],
      },
    ],
  });

  assert.equal(fixture.rounds[0].title, "Fecha 1");
  assert.equal(fixture.rounds[0].matches[0].timeSlot, "19:00");
  assert.equal(fixture.rounds[0].matches[0].result.winner, "teamA");
  assert.equal(fixture.rounds[0].matches[0].result.sets[0].own, "6");
});
