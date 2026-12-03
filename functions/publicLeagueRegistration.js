const { onRequest } = require("firebase-functions/v2/https");

const { admin, applyCors, getDb, handlePreflight, logger } = require("./mercadoPagoShared");
const { buildEmailsLowerArray, computePendingLinkEmailsLower } = require("./emailLinking");

// Dias en el mismo orden/formato que usa la app (DAY_LABELS en
// src/services/leaguesService.js) para armar el label de horario de la
// liga (dia fijo) en la pagina publica.
const DAY_LABELS = {
  monday: "Lunes",
  tuesday: "Martes",
  wednesday: "Miercoles",
  thursday: "Jueves",
  friday: "Viernes",
  saturday: "Sabado",
  sunday: "Domingo",
};

const ACTIVE_REQUEST_STATUSES = new Set(["pending", "awaiting_partner"]);

function normalizeString(value, fallback = "") {
  const normalized = String(value ?? "").trim();
  return normalized || fallback;
}

function normalizePhone(value) {
  return String(value ?? "").replace(/\D/g, "");
}

function normalizeForCompare(value) {
  return String(value ?? "")
    .trim()
    .toLowerCase();
}

function buildPlayerFullName(player = {}) {
  return normalizeForCompare(`${player?.nombre || ""} ${player?.apellido || ""}`);
}

// Pura: la liga acepta inscripciones por el link solo si esta activa Y el
// organizador abrio el interruptor "Inscripcion por link" (publicLinkConfig
// .registrationEnabled). Por defecto nace cerrado (ver normalizePublicLinkConfig
// en leaguesService.js).
function isLeagueRegistrationOpen(league = {}) {
  return (
    String(league?.status || "") === "active" &&
    league?.publicLinkConfig?.registrationEnabled === true
  );
}

// Pura: default true (manual) si el campo no esta cargado - mismo criterio
// que normalizePublicLinkConfig en leaguesService.js.
function isManualApprovalEnabled(league = {}) {
  return league?.publicLinkConfig?.manualApproval !== false;
}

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

function normalizePublicPlayerInput(raw = {}) {
  return {
    nombre: normalizeString(raw?.nombre).slice(0, 60),
    apellido: normalizeString(raw?.apellido).slice(0, 60),
    categoria: normalizeString(raw?.categoria).slice(0, 20),
    telefono: normalizeString(raw?.telefono).slice(0, 40),
    email: normalizeString(raw?.email).slice(0, 120),
  };
}

// Pura: valida que el/los jugadores tengan nombre+apellido (y categoria, si
// la liga es "suma"), y que haya al menos un telefono cargado (en pareja,
// alcanza con uno de los dos). Devuelve { valid, error } en vez de tirar,
// para poder testearla sin mockear Express.
function validatePublicLeaguePlayers({ teamType, requireCategory, player1, player2 }) {
  if (!player1?.nombre || !player1?.apellido) {
    return { valid: false, error: "Completa tu nombre y apellido." };
  }

  if (teamType === "pair" && (!player2?.nombre || !player2?.apellido)) {
    return { valid: false, error: "Completa el nombre y apellido de tu compañero/a." };
  }

  if (requireCategory) {
    if (!player1.categoria || (teamType === "pair" && !player2?.categoria)) {
      return { valid: false, error: "Selecciona la categoria de cada jugador." };
    }
  }

  const hasPhone =
    teamType === "pair"
      ? Boolean(player1.telefono) || Boolean(player2?.telefono)
      : Boolean(player1.telefono);

  if (!hasPhone) {
    return { valid: false, error: "Carga al menos un telefono de contacto." };
  }

  return { valid: true, error: "" };
}

// Pura: busca si ya existe una solicitud pendiente o un jugador/pareja ya
// inscripto con el mismo telefono (individual) o el mismo par de nombres
// (pareja), para no duplicar inscripciones por el link.
function findPublicLeagueDuplicate({ teamType, player1, player2, pendingRequests = [], players = [] }) {
  if (teamType === "pair") {
    const incomingSignature = `${buildPlayerFullName(player1)} / ${buildPlayerFullName(player2 || {})}`;

    const pendingMatch = pendingRequests.some((request) => {
      if (!ACTIVE_REQUEST_STATUSES.has(String(request?.status || ""))) {
        return false;
      }
      const signature = `${buildPlayerFullName(request?.requester)} / ${buildPlayerFullName(
        request?.partner || {}
      )}`;
      return signature === incomingSignature;
    });

    if (pendingMatch) {
      return { duplicate: true, reason: "pending_request" };
    }

    const pairsByNumber = players.reduce((accumulator, player) => {
      const pairNumber = Number(player?.pairNumber || 0);
      if (!pairNumber) return accumulator;
      if (!accumulator[pairNumber]) accumulator[pairNumber] = [];
      accumulator[pairNumber].push(player);
      return accumulator;
    }, {});

    const confirmedMatch = Object.values(pairsByNumber).some((pairPlayers) => {
      if (pairPlayers.length !== 2) return false;
      const signature = `${buildPlayerFullName(pairPlayers[0])} / ${buildPlayerFullName(pairPlayers[1])}`;
      return signature === incomingSignature;
    });

    if (confirmedMatch) {
      return { duplicate: true, reason: "already_registered" };
    }

    return { duplicate: false, reason: "" };
  }

  const incomingPhone = normalizePhone(player1.telefono);
  const incomingName = buildPlayerFullName(player1);

  const matchesPlayer = (candidate = {}) => {
    const candidatePhone = normalizePhone(candidate?.telefono);
    if (incomingPhone && candidatePhone) {
      return incomingPhone === candidatePhone;
    }
    return buildPlayerFullName(candidate) === incomingName;
  };

  const pendingMatch = pendingRequests.some(
    (request) =>
      ACTIVE_REQUEST_STATUSES.has(String(request?.status || "")) && matchesPlayer(request?.requester)
  );

  if (pendingMatch) {
    return { duplicate: true, reason: "pending_request" };
  }

  const confirmedMatch = players.some((player) => matchesPlayer(player));

  if (confirmedMatch) {
    return { duplicate: true, reason: "already_registered" };
  }

  return { duplicate: false, reason: "" };
}

// Punto 11: lo que sigue sanitiza el fixture/jugadores para la pagina
// publica de SEGUIMIENTO (/liga/[leagueId]) - solo nombres, resultados,
// horarios y sede. Nunca se incluye telefono ni email, aunque esten
// presentes en el documento real (normalizePlayerEntry en leaguesService.js
// SI guarda telefono/email en league.players, por eso hace falta filtrar
// campo por campo en vez de pasar el objeto entero).
function sanitizePlayerForPublic(player = {}) {
  return {
    id: normalizeString(player?.id),
    nombre: normalizeString(player?.nombre),
    apellido: normalizeString(player?.apellido),
    categoria: normalizeString(player?.categoria),
    sexo: normalizeString(player?.sexo),
    ladoJuego: normalizeString(player?.ladoJuego),
    pairNumber: Number(player?.pairNumber || 0),
  };
}

function sanitizeTeamForPublic(team = {}) {
  return {
    id: normalizeString(team?.id),
    label: normalizeString(team?.label),
    players: Array.isArray(team?.players) ? team.players.map(sanitizePlayerForPublic) : [],
  };
}

function sanitizeReplacementsForPublic(replacements = {}) {
  if (!replacements || typeof replacements !== "object" || Array.isArray(replacements)) {
    return {};
  }

  return Object.entries(replacements).reduce((accumulator, [key, value]) => {
    accumulator[key] = {
      requested: Boolean(value?.requested),
      titular: value?.titular ? sanitizePlayerForPublic(value.titular) : null,
      replacement: value?.replacement ? sanitizePlayerForPublic(value.replacement) : null,
    };
    return accumulator;
  }, {});
}

function sanitizeMatchForPublic(match = {}) {
  return {
    id: normalizeString(match?.id),
    order: Number(match?.order || 0),
    timeSlot: normalizeString(match?.timeSlot),
    scheduledAtMillis: Number(match?.scheduledAtMillis || 0),
    completedAtMillis: Number(match?.completedAtMillis || 0),
    teamA: sanitizeTeamForPublic(match?.teamA),
    teamB: sanitizeTeamForPublic(match?.teamB),
    result: {
      winner: normalizeString(match?.result?.winner),
      score: normalizeString(match?.result?.score),
      reason: normalizeString(match?.result?.reason),
      sets: Array.isArray(match?.result?.sets)
        ? match.result.sets.map((set) => ({
            own: String(set?.own ?? ""),
            rival: String(set?.rival ?? ""),
          }))
        : [],
    },
    replacements: sanitizeReplacementsForPublic(match?.replacements),
  };
}

function sanitizeRoundForPublic(round = {}) {
  return {
    id: normalizeString(round?.id),
    title: normalizeString(round?.title),
    scheduleLabel: normalizeString(round?.scheduleLabel),
    scheduledDateMillis: Number(round?.scheduledDateMillis || 0),
    completedAtMillis: Number(round?.completedAtMillis || 0),
    suspensionMode: normalizeString(round?.suspensionMode),
    matches: Array.isArray(round?.matches) ? round.matches.map(sanitizeMatchForPublic) : [],
  };
}

function sanitizeFixtureForPublic(fixture = {}) {
  return {
    rounds: Array.isArray(fixture?.rounds) ? fixture.rounds.map(sanitizeRoundForPublic) : [],
  };
}

function sanitizeScoringSettingsForPublic(scoringSettings = {}) {
  return {
    pointsWin: Number(scoringSettings?.pointsWin ?? 3),
    pointsLoss: Number(scoringSettings?.pointsLoss ?? 1),
    pointsWalkoverWin: Number(scoringSettings?.pointsWalkoverWin ?? scoringSettings?.pointsWin ?? 3),
    threeSetWinPenalty: Number(scoringSettings?.threeSetWinPenalty ?? 0),
    replacementPenalty: Number(scoringSettings?.replacementPenalty ?? 0),
    replacementQuota: Number(scoringSettings?.replacementQuota ?? 0),
  };
}

function buildPublicLeagueInfo(leagueId, league) {
  const open = isLeagueRegistrationOpen(league);
  const followEnabled = league?.publicLinkConfig?.followEnabled === true;

  const baseInfo = {
    id: leagueId,
    nombre: normalizeString(league?.nombre, "Liga"),
    teamType: league?.teamType === "individual" ? "individual" : "pair",
    individualSideMode: league?.individualSideMode === "libre" ? "libre" : "fijo",
    categoria: normalizeString(league?.categoria || league?.sumaLabel, "Libre"),
    modalidadCategoria: normalizeString(league?.modalidadCategoria, "libre"),
    scheduleLabel: buildScheduleLabel(league?.scheduleConfig || {}),
    venueName: normalizeString(league?.complejo?.nombre || league?.complejoNombre),
    roundPricePerPlayer: Number(league?.paymentConfig?.roundPricePerPlayer || 0),
    organizerName: normalizeString(league?.organizerName),
    organizerLogoUrl: normalizeString(league?.organizerLogoUrl),
    status: league?.status || "active",
    open,
    reason: open ? "" : "closed",
    followEnabled,
  };

  if (!followEnabled) {
    return baseInfo;
  }

  return {
    ...baseInfo,
    scoringSettings: sanitizeScoringSettingsForPublic(league?.scoringSettings),
    fixture: sanitizeFixtureForPublic(league?.fixture),
    players: Array.isArray(league?.players) ? league.players.map(sanitizePlayerForPublic) : [],
  };
}

async function listActiveLeagueRequests(db, leagueId) {
  const snapshot = await db
    .collection("leagueRegistrationRequests")
    .where("leagueId", "==", leagueId)
    .get();

  return snapshot.docs
    .map((docSnapshot) => docSnapshot.data() || {})
    .filter((request) => ACTIVE_REQUEST_STATUSES.has(String(request?.status || "")));
}

function buildPublicLinkPlayerEntry(player, pairNumber) {
  return {
    id: `guest-${Date.now()}-${Math.round(Math.random() * 1e6)}`,
    type: "guest",
    linkedUserId: "",
    nombre: player.nombre,
    apellido: player.apellido,
    telefono: player.telefono,
    email: player.email,
    categoria: player.categoria,
    sexo: "",
    ciudad: "",
    provincia: "",
    foto: "",
    ladoJuego: "ambos",
    ladoPreferido: "Ambos lados",
    pairNumber,
    registrationSource: "public_link",
  };
}

const getPublicLeagueInfo = onRequest({ invoker: "public" }, async (req, res) => {
  if (handlePreflight(req, res)) {
    return;
  }

  applyCors(res);

  if (req.method !== "GET") {
    res.status(405).json({ error: "Method not allowed" });
    return;
  }

  try {
    const leagueId = normalizeString(req.query?.leagueId);

    if (!leagueId) {
      res.status(400).json({ error: "leagueId is required" });
      return;
    }

    const db = getDb();
    const leagueSnapshot = await db.collection("leagues").doc(leagueId).get();

    if (!leagueSnapshot.exists) {
      res.status(404).json({ error: "No encontramos la liga." });
      return;
    }

    res.status(200).json(buildPublicLeagueInfo(leagueId, leagueSnapshot.data() || {}));
  } catch (error) {
    logger.error("getPublicLeagueInfo failed", error);
    res.status(500).json({ error: "No pudimos cargar la liga." });
  }
});

const submitPublicLeagueRegistration = onRequest({ invoker: "public" }, async (req, res) => {
  if (handlePreflight(req, res)) {
    return;
  }

  applyCors(res);

  if (req.method !== "POST") {
    res.status(405).json({ error: "Method not allowed" });
    return;
  }

  try {
    const payload = req.body || {};
    const leagueId = normalizeString(payload.leagueId);

    if (!leagueId) {
      res.status(400).json({ error: "leagueId es obligatorio." });
      return;
    }

    const db = getDb();
    const leagueRef = db.collection("leagues").doc(leagueId);
    const leagueSnapshot = await leagueRef.get();

    if (!leagueSnapshot.exists) {
      res.status(404).json({ error: "No encontramos la liga." });
      return;
    }

    const league = leagueSnapshot.data() || {};

    if (!isLeagueRegistrationOpen(league)) {
      res.status(409).json({ error: "La inscripcion por link no esta disponible para esta liga." });
      return;
    }

    const teamType = league.teamType === "individual" ? "individual" : "pair";
    const player1 = normalizePublicPlayerInput(payload.player1);
    const player2 = teamType === "pair" ? normalizePublicPlayerInput(payload.player2) : null;
    const requireCategory = normalizeString(league.modalidadCategoria) === "suma";
    const notes = normalizeString(payload.notes).slice(0, 500);

    const validation = validatePublicLeaguePlayers({
      teamType,
      requireCategory,
      player1,
      player2,
    });

    if (!validation.valid) {
      res.status(400).json({ error: validation.error });
      return;
    }

    const pendingRequests = await listActiveLeagueRequests(db, leagueId);
    const currentPlayers = Array.isArray(league.players) ? league.players : [];

    const duplicate = findPublicLeagueDuplicate({
      teamType,
      player1,
      player2,
      pendingRequests,
      players: currentPlayers,
    });

    if (duplicate.duplicate) {
      const message =
        duplicate.reason === "pending_request"
          ? "Ya hay una solicitud pendiente con estos datos para esta liga."
          : "Ya estas inscripto en esta liga.";
      res.status(409).json({ error: message });
      return;
    }

    const manualApproval = isManualApprovalEnabled(league);

    if (manualApproval) {
      const requestPayload = {
        leagueId,
        leagueName: normalizeString(league.nombre, "Liga"),
        organizerId: league.organizerId || league.createdBy || "",
        organizerName: league.organizerName || league.createdByName || "Organizador",
        requester: { ...player1, linkedUserId: "", id: "" },
        partner: player2 ? { ...player2, linkedUserId: "", id: "" } : null,
        status: "pending",
        teamType,
        notes,
        registrationSource: "public_link",
        // Para vincular esta solicitud a una cuenta de la app cuando el
        // jugador verifique ese mismo email (linkVerifiedEmailRegistrations.js).
        playerEmailsLower: buildEmailsLowerArray(player1.email, player2?.email || ""),
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
        createdAtMillis: Date.now(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      };

      const createdRef = await db.collection("leagueRegistrationRequests").add(requestPayload);
      res.status(200).json({ id: createdRef.id, status: "pending" });
      return;
    }

    // Aprobacion automatica: agrega directo a league.players dentro de una
    // transaccion, para no perder jugadores si llegan dos inscripciones al
    // mismo tiempo (el numero de pareja se calcula adentro de la misma
    // transaccion, sobre el valor mas reciente).
    await db.runTransaction(async (transaction) => {
      const freshSnapshot = await transaction.get(leagueRef);
      const freshPlayers = Array.isArray(freshSnapshot.data()?.players)
        ? freshSnapshot.data().players
        : [];

      const nextPairNumber =
        teamType === "pair"
          ? Math.max(0, ...freshPlayers.map((player) => Number(player?.pairNumber || 0))) + 1
          : 0;

      const newPlayers = [buildPublicLinkPlayerEntry(player1, nextPairNumber)];
      if (player2) {
        newPlayers.push(buildPublicLinkPlayerEntry(player2, nextPairNumber));
      }

      const nextPlayers = [...freshPlayers, ...newPlayers];

      transaction.update(leagueRef, {
        players: nextPlayers,
        // Indice para vincular por email (ver emailLinking.js): se recalcula
        // entero a partir del array nuevo, nunca con arrayUnion, para que no
        // pueda desincronizarse de los jugadores reales.
        pendingLinkEmailsLower: computePendingLinkEmailsLower(nextPlayers),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
    });

    res.status(200).json({ status: "confirmed" });
  } catch (error) {
    logger.error("submitPublicLeagueRegistration failed", error);
    res.status(500).json({ error: "No pudimos registrar la inscripcion." });
  }
});

module.exports = {
  getPublicLeagueInfo,
  submitPublicLeagueRegistration,
  isLeagueRegistrationOpen,
  isManualApprovalEnabled,
  buildScheduleLabel,
  validatePublicLeaguePlayers,
  findPublicLeagueDuplicate,
  buildPublicLeagueInfo,
  sanitizeFixtureForPublic,
  sanitizePlayerForPublic,
};
