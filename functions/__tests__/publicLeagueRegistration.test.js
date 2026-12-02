const assert = require("node:assert/strict");
const { test } = require("node:test");

const {
  isLeagueRegistrationOpen,
  isManualApprovalEnabled,
  buildScheduleLabel,
  validatePublicLeaguePlayers,
  findPublicLeagueDuplicate,
  buildPublicLeagueInfo,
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
