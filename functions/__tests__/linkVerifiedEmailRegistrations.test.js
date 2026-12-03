const assert = require("node:assert/strict");
const { test } = require("node:test");

const {
  linkTournamentRegistrations,
  linkLeagueRequests,
  linkLeaguePlayers,
  hasPendingTournamentMatch,
  hasPendingLeagueRequestMatch,
  hasPendingLeaguePlayerMatch,
} = require("../linkVerifiedEmailRegistrations");

// Fakes minimos de Firestore: alcanzan para probar la orquestacion
// (que docs se tocan y con que updates) sin un emulador. La logica de
// decision en si ya esta testeada aparte en emailLinking.test.js.

function makeFakeDocSnapshot(id, data) {
  const updates = [];
  return {
    id,
    data: () => data,
    ref: {
      id,
      update: async (patch) => {
        updates.push(patch);
        Object.assign(data, patch);
      },
      updateCalls: updates,
    },
  };
}

function makeFakeCollection(docs) {
  return {
    where: () => ({
      get: async () => ({ docs }),
      limit: () => ({
        get: async () => ({ docs, empty: docs.length === 0 }),
      }),
    }),
  };
}

test("linkTournamentRegistrations: vincula player1Id y deja constancia del update", async () => {
  const doc = makeFakeDocSnapshot("reg-1", {
    player1Email: "ana@gmail.com",
    player1Id: "",
    player2Email: "",
    player2Id: "",
  });
  const db = { collectionGroup: () => makeFakeCollection([doc]) };

  const linked = await linkTournamentRegistrations(db, "ana@gmail.com", "uid-1");

  assert.equal(linked, 1);
  assert.equal(doc.ref.updateCalls.length, 1);
  assert.equal(doc.ref.updateCalls[0].player1Id, "uid-1");
});

test("linkTournamentRegistrations: no toca nada si no hay coincidencia sin vincular", async () => {
  const doc = makeFakeDocSnapshot("reg-1", {
    player1Email: "otro@gmail.com",
    player1Id: "",
    player2Email: "",
    player2Id: "",
  });
  const db = { collectionGroup: () => makeFakeCollection([doc]) };

  const linked = await linkTournamentRegistrations(db, "ana@gmail.com", "uid-1");

  assert.equal(linked, 0);
  assert.equal(doc.ref.updateCalls.length, 0);
});

test("linkLeagueRequests: vincula al requester usando notacion de punto", async () => {
  const doc = makeFakeDocSnapshot("req-1", {
    requester: { email: "ana@gmail.com", linkedUserId: "" },
    partner: null,
  });
  const db = { collection: () => makeFakeCollection([doc]) };

  const linked = await linkLeagueRequests(db, "ana@gmail.com", "uid-1");

  assert.equal(linked, 1);
  assert.equal(doc.ref.updateCalls[0]["requester.linkedUserId"], "uid-1");
});

test("linkLeaguePlayers: vincula dentro de una transaccion y recalcula pendingLinkEmailsLower", async () => {
  const leagueData = {
    players: [
      { id: "guest-1", type: "guest", email: "ana@gmail.com", linkedUserId: "" },
      { id: "registered-xyz", type: "registered", email: "", linkedUserId: "xyz" },
    ],
  };
  const leagueDoc = makeFakeDocSnapshot("liga-1", leagueData);
  const updateCalls = [];
  const db = {
    collection: () => makeFakeCollection([leagueDoc]),
    runTransaction: async (fn) => {
      const tx = {
        get: async (ref) => ({ data: () => leagueData }),
        update: (ref, patch) => {
          updateCalls.push(patch);
          Object.assign(leagueData, patch);
        },
      };
      return fn(tx);
    },
  };

  const linked = await linkLeaguePlayers(db, "ana@gmail.com", "uid-1");

  assert.equal(linked, 1);
  assert.equal(updateCalls.length, 1);
  assert.equal(updateCalls[0].players[0].linkedUserId, "uid-1");
  assert.deepEqual(updateCalls[0].pendingLinkEmailsLower, []);
});

test("hasPendingTournamentMatch: true si hay al menos un doc (sin devolver nada mas)", async () => {
  const doc = makeFakeDocSnapshot("reg-1", { player1Email: "ana@gmail.com" });
  const db = { collectionGroup: () => makeFakeCollection([doc]) };
  assert.equal(await hasPendingTournamentMatch(db, "ana@gmail.com"), true);
});

test("hasPendingTournamentMatch: false si no hay ningun doc", async () => {
  const db = { collectionGroup: () => makeFakeCollection([]) };
  assert.equal(await hasPendingTournamentMatch(db, "ana@gmail.com"), false);
});

test("hasPendingLeagueRequestMatch: true/false segun haya o no coincidencias", async () => {
  const doc = makeFakeDocSnapshot("req-1", { requester: { email: "ana@gmail.com" } });
  const dbWithMatch = { collection: () => makeFakeCollection([doc]) };
  const dbWithoutMatch = { collection: () => makeFakeCollection([]) };
  assert.equal(await hasPendingLeagueRequestMatch(dbWithMatch, "ana@gmail.com"), true);
  assert.equal(await hasPendingLeagueRequestMatch(dbWithoutMatch, "ana@gmail.com"), false);
});

test("hasPendingLeaguePlayerMatch: true/false segun haya o no coincidencias", async () => {
  const doc = makeFakeDocSnapshot("liga-1", { pendingLinkEmailsLower: ["ana@gmail.com"] });
  const dbWithMatch = { collection: () => makeFakeCollection([doc]) };
  const dbWithoutMatch = { collection: () => makeFakeCollection([]) };
  assert.equal(await hasPendingLeaguePlayerMatch(dbWithMatch, "ana@gmail.com"), true);
  assert.equal(await hasPendingLeaguePlayerMatch(dbWithoutMatch, "ana@gmail.com"), false);
});
