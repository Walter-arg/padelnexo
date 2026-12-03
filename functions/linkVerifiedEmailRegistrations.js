const { onRequest } = require("firebase-functions/v2/https");

const { admin, applyCors, getDb, handlePreflight, logger } = require("./mercadoPagoShared");
const {
  normalizeEmailLower,
  resolveTournamentRegistrationLinkUpdates,
  resolveLeagueRequestLinkUpdates,
  computePendingLinkEmailsLower,
  relinkLeaguePlayers,
} = require("./emailLinking");

// Vincula las inscripciones por link (torneos y ligas) que coincidan con el
// EMAIL YA VERIFICADO del usuario logueado que llama a esta funcion. Nunca
// vincula el email de otra persona: el uid y el email siempre salen del ID
// token verificado server-side, nunca de lo que mande el cliente en el
// body (ver punto 10 de la sesion: nunca confiar en el cliente para esto).
//
// Requiere login (Authorization: Bearer <idToken>), pero sigue siendo
// "invoker: public" porque el cliente (app/web) no tiene credenciales de
// IAM de Google Cloud, solo un ID token de Firebase Auth - el chequeo de
// quien puede llamarla pasa adentro, verificando ese token.
async function getVerifiedCallerEmail(req) {
  const authHeader = String(req.get?.("Authorization") || req.headers?.authorization || "");
  const match = authHeader.match(/^Bearer (.+)$/i);

  if (!match) {
    return { error: "missing_id_token" };
  }

  let decodedToken;

  try {
    decodedToken = await admin.auth().verifyIdToken(match[1]);
  } catch (error) {
    logger.warn("linkVerifiedEmailRegistrations: token invalido", error);
    return { error: "invalid_id_token" };
  }

  // Se vuelve a pedir el usuario fresco (nunca el claim del token, que
  // puede estar desactualizado si la verificacion del email fue hace
  // segundos) para confirmar emailVerified con el dato mas reciente.
  const freshUser = await admin.auth().getUser(decodedToken.uid);

  if (!freshUser.emailVerified || !freshUser.email) {
    return { error: "email_not_verified" };
  }

  return { uid: freshUser.uid, emailLower: normalizeEmailLower(freshUser.email) };
}

// Para hasPendingEmailLinkRegistrations: a diferencia de
// getVerifiedCallerEmail, NO exige que el email ya este verificado - la
// funcion de chequeo tiene que poder responder ANTES de que el usuario
// verifique, para decidir si mostrarle el banner en la home. El uid y el
// email siguen saliendo siempre del ID token verificado, nunca del cliente.
async function getCallerEmail(req) {
  const authHeader = String(req.get?.("Authorization") || req.headers?.authorization || "");
  const match = authHeader.match(/^Bearer (.+)$/i);

  if (!match) {
    return { error: "missing_id_token" };
  }

  let decodedToken;

  try {
    decodedToken = await admin.auth().verifyIdToken(match[1]);
  } catch (error) {
    return { error: "invalid_id_token" };
  }

  const freshUser = await admin.auth().getUser(decodedToken.uid);
  const emailLower = normalizeEmailLower(freshUser.email || "");

  if (!emailLower) {
    return { error: "no_email" };
  }

  return { emailLower };
}

async function hasPendingTournamentMatch(db, emailLower) {
  const snapshot = await db
    .collectionGroup("registrations")
    .where("playerEmailsLower", "array-contains", emailLower)
    .limit(1)
    .get();

  return !snapshot.empty;
}

async function hasPendingLeagueRequestMatch(db, emailLower) {
  const snapshot = await db
    .collection("leagueRegistrationRequests")
    .where("playerEmailsLower", "array-contains", emailLower)
    .limit(1)
    .get();

  return !snapshot.empty;
}

async function hasPendingLeaguePlayerMatch(db, emailLower) {
  const snapshot = await db
    .collection("leagues")
    .where("pendingLinkEmailsLower", "array-contains", emailLower)
    .limit(1)
    .get();

  return !snapshot.empty;
}

async function linkTournamentRegistrations(db, emailLower, uid) {
  const snapshot = await db
    .collectionGroup("registrations")
    .where("playerEmailsLower", "array-contains", emailLower)
    .get();

  let linked = 0;

  for (const docSnapshot of snapshot.docs) {
    const registration = docSnapshot.data() || {};
    const updates = resolveTournamentRegistrationLinkUpdates(registration, emailLower, uid);

    if (Object.keys(updates).length === 0) {
      continue;
    }

    updates.playerEmailsLower = admin.firestore.FieldValue.arrayRemove(emailLower);
    await docSnapshot.ref.update(updates);
    linked += 1;
  }

  return linked;
}

async function linkLeagueRequests(db, emailLower, uid) {
  const snapshot = await db
    .collection("leagueRegistrationRequests")
    .where("playerEmailsLower", "array-contains", emailLower)
    .get();

  let linked = 0;

  for (const docSnapshot of snapshot.docs) {
    const request = docSnapshot.data() || {};
    const updates = resolveLeagueRequestLinkUpdates(request, emailLower, uid);

    if (Object.keys(updates).length === 0) {
      continue;
    }

    updates.playerEmailsLower = admin.firestore.FieldValue.arrayRemove(emailLower);
    await docSnapshot.ref.update(updates);
    linked += 1;
  }

  return linked;
}

async function linkLeaguePlayers(db, emailLower, uid) {
  const snapshot = await db
    .collection("leagues")
    .where("pendingLinkEmailsLower", "array-contains", emailLower)
    .get();

  let linked = 0;

  for (const docSnapshot of snapshot.docs) {
    const leagueRef = docSnapshot.ref;

    await db.runTransaction(async (transaction) => {
      const freshSnapshot = await transaction.get(leagueRef);
      const freshPlayers = Array.isArray(freshSnapshot.data()?.players)
        ? freshSnapshot.data().players
        : [];

      const { players: nextPlayers, changed } = relinkLeaguePlayers(freshPlayers, emailLower, uid);

      if (!changed) {
        return;
      }

      transaction.update(leagueRef, {
        players: nextPlayers,
        pendingLinkEmailsLower: computePendingLinkEmailsLower(nextPlayers),
      });
    });

    linked += 1;
  }

  return linked;
}

const linkVerifiedEmailRegistrations = onRequest({ invoker: "public" }, async (req, res) => {
  if (handlePreflight(req, res)) {
    return;
  }

  applyCors(res);

  if (req.method !== "POST") {
    res.status(405).json({ error: "Method not allowed" });
    return;
  }

  try {
    const { uid, emailLower, error } = await getVerifiedCallerEmail(req);

    if (error) {
      // "email_not_verified" no es un error del cliente: la app llama a
      // esto despues de refreshEmailVerified(), puede llamar aunque todavia
      // no este verificado. Se responde 200 con linked:0 para no generar
      // ruido de error en el cliente por algo esperado.
      if (error === "email_not_verified") {
        res.status(200).json({ linked: 0 });
        return;
      }

      res.status(401).json({ error });
      return;
    }

    const db = getDb();
    const [tournamentsLinked, leagueRequestsLinked, leaguePlayersLinked] = await Promise.all([
      linkTournamentRegistrations(db, emailLower, uid),
      linkLeagueRequests(db, emailLower, uid),
      linkLeaguePlayers(db, emailLower, uid),
    ]);

    res.status(200).json({
      linked: tournamentsLinked + leagueRequestsLinked + leaguePlayersLinked,
    });
  } catch (error) {
    logger.error("linkVerifiedEmailRegistrations failed", error);
    res.status(500).json({ error: "No pudimos vincular tus inscripciones." });
  }
});

// Punto 10.1: solo responde si/no (hasPending), nunca en que liga/torneo ni
// ningun otro dato - pensada para decidir si mostrar el banner "verifica tu
// email" en la home ANTES de que el usuario verifique nada. Cualquier
// problema (token invalido, sin email, error de Firestore) responde
// hasPending:false en vez de un error, a proposito: evita que una
// respuesta distinta funcione como canal lateral, y de cualquier forma no
// hay nada mas seguro que mostrar que "false" si algo no se pudo chequear.
const hasPendingEmailLinkRegistrations = onRequest({ invoker: "public" }, async (req, res) => {
  if (handlePreflight(req, res)) {
    return;
  }

  applyCors(res);

  if (req.method !== "POST") {
    res.status(405).json({ error: "Method not allowed" });
    return;
  }

  try {
    const { emailLower, error } = await getCallerEmail(req);

    if (error) {
      res.status(200).json({ hasPending: false });
      return;
    }

    const db = getDb();
    const [tournamentMatch, leagueRequestMatch, leaguePlayerMatch] = await Promise.all([
      hasPendingTournamentMatch(db, emailLower),
      hasPendingLeagueRequestMatch(db, emailLower),
      hasPendingLeaguePlayerMatch(db, emailLower),
    ]);

    res.status(200).json({
      hasPending: tournamentMatch || leagueRequestMatch || leaguePlayerMatch,
    });
  } catch (error) {
    logger.error("hasPendingEmailLinkRegistrations failed", error);
    res.status(200).json({ hasPending: false });
  }
});

module.exports = {
  linkVerifiedEmailRegistrations,
  hasPendingEmailLinkRegistrations,
  linkTournamentRegistrations,
  linkLeagueRequests,
  linkLeaguePlayers,
  hasPendingTournamentMatch,
  hasPendingLeagueRequestMatch,
  hasPendingLeaguePlayerMatch,
};
