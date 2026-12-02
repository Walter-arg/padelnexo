import { useEffect, useMemo, useRef, useState } from "react";
import {
  Image,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as DocumentPicker from "expo-document-picker";

import AppButton from "./AppButton";
import AutocompleteField from "./AutocompleteField";
import AvailabilityEditor from "./AvailabilityEditor";
import AvailabilitySummary from "./AvailabilitySummary";
import SelectField from "./SelectField";
import { colors, spacing } from "../config/theme";
import { getMercadoPagoReturnUrls } from "../config/mercadoPago";
import {
  createTournamentMercadoPagoPreference,
  persistPendingMercadoPagoCheckout,
} from "../services/mercadoPagoCheckoutService";
import { sendChatMessage } from "../services/chatService";
import { LEAGUE_CATEGORY_OPTIONS } from "../services/leaguesService";
import { normalizeMercadoPagoConfig } from "../services/mercadoPagoConfigService";
import { listPlayers } from "../services/playersService";
import { getTournamentAvailabilitySummaryItems } from "../services/tournamentAvailabilityService";
import { hasProfileImage } from "../utils/defaultProfileImage";
import {
  buildTournamentWelcomeMessage,
  cancelTournamentRegistrationWithdrawal,
  requestTournamentRegistrationWithdrawal,
  registerPairToTournament,
  updateTournamentRegistration,
  uploadTournamentPaymentReceipt,
} from "../services/tournamentsService";

function normalizeText(value = "") {
  return String(value || "").trim().toLowerCase();
}

function isPdfReceipt(asset = {}) {
  const fileName = String(asset?.fileName || asset?.name || "").toLowerCase();
  const mimeType = String(asset?.mimeType || asset?.type || "").toLowerCase();

  return mimeType.includes("pdf") || fileName.endsWith(".pdf");
}

function isImageReceipt(asset = {}) {
  const fileName = String(asset?.fileName || asset?.name || "").toLowerCase();
  const mimeType = String(asset?.mimeType || asset?.type || "").toLowerCase();

  return (
    mimeType.startsWith("image/") ||
    /\.(jpe?g|png|webp|heic|heif)$/i.test(fileName)
  );
}

function isSupportedReceipt(asset = {}) {
  return isPdfReceipt(asset) || isImageReceipt(asset);
}

function buildCurrentPlayerPayload(userData = {}, fallbackPlayer = null) {
  return {
    userId: userData?.uid || "",
    playerId: userData?.uid || "",
    name: userData?.name || "Jugador",
    category: userData?.category || fallbackPlayer?.categoria || "",
    sex: userData?.sex || fallbackPlayer?.sexo || "Masculino",
  };
}

function buildPartnerLabel(player = {}) {
  return [player?.nombre || "", player?.apellido || ""].filter(Boolean).join(" ").trim();
}

function getPlayerDisplayName(player = {}) {
  return buildPartnerLabel(player) || player?.nombre || "Jugador";
}

function normalizeCategoryTag(value = "") {
  return String(value || "").trim().toLowerCase();
}

function areSimpleObjectsEqual(left = {}, right = {}) {
  return JSON.stringify(left || {}) === JSON.stringify(right || {});
}

function arePartnerSelectionsEqual(left = null, right = null) {
  if (!left && !right) {
    return true;
  }

  if (!left || !right) {
    return false;
  }

  return (
    String(left.id || "") === String(right.id || "") &&
    String(left.nombre || "") === String(right.nombre || "") &&
    String(left.apellido || "") === String(right.apellido || "") &&
    String(left.categoria || "") === String(right.categoria || "") &&
    String(left.ciudad || "") === String(right.ciudad || "") &&
    String(left.sexo || "") === String(right.sexo || "") &&
    Boolean(left.isGuest) === Boolean(right.isGuest)
  );
}

function areAssetsEqual(left = null, right = null) {
  if (!left && !right) {
    return true;
  }

  if (!left || !right) {
    return false;
  }

  return (
    String(left.uri || "") === String(right.uri || "") &&
    String(left.fileName || "") === String(right.fileName || "")
  );
}

function appendCheckoutQueryParams(baseUrl = "", params = {}) {
  const normalizedBaseUrl = String(baseUrl || "").trim();

  if (!normalizedBaseUrl) {
    return "";
  }

  const queryParams = new URLSearchParams();

  Object.entries(params || {}).forEach(([key, value]) => {
    const normalizedValue = String(value || "").trim();

    if (normalizedValue) {
      queryParams.set(key, normalizedValue);
    }
  });

  const queryString = queryParams.toString();
  return queryString ? `${normalizedBaseUrl}?${queryString}` : normalizedBaseUrl;
}

function buildCategoryWarning(tournament = {}, player1 = null, player2 = null) {
  if (!player1 || !player2) {
    return "";
  }

  const composition = tournament?.compositionConfig || {};

  if (composition.categoryFormat === "suma") {
    return "Aviso: la categoria del torneo es orientativa y la pareja se puede cargar igual.";
  }

  if (!composition.fixedCategoryA) {
    return "";
  }

  const expectedCategory = normalizeCategoryTag(composition.fixedCategoryA);
  const mismatchedPlayers = [player1, player2]
    .filter((player) => normalizeCategoryTag(player?.categoria) !== expectedCategory)
    .map((player) => getPlayerDisplayName(player));

  if (!mismatchedPlayers.length) {
    return "";
  }

  return `Aviso: ${mismatchedPlayers.join(" y ")} no pertenece a la categoria del torneo, pero se permite la carga.`;
}

function buildPartnerPayload(player = {}) {
  return {
    userId: player?.id || "",
    playerId: player?.id || "",
    name: buildPartnerLabel(player) || player?.nombre || "Jugador",
    category: player?.categoria || "",
    sex: player?.sexo || "Masculino",
  };
}

function buildManualPlayerPayload(player = {}) {
  return {
    userId: "",
    playerId: player?.id || `guest-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    name: [player?.nombre || "", player?.apellido || ""].filter(Boolean).join(" ").trim() || player?.nombre || "Jugador",
    category: player?.categoria || "",
    sex: player?.sexo || "Masculino",
  };
}

function getRegistrationStatusLabel(registration = {}) {
  if (registration?.withdrawalStatus === "confirmed") {
    return "Baja confirmada";
  }

  if (registration?.withdrawalStatus === "requested") {
    return "Solicitud de baja en revision";
  }

  if (registration?.status === "confirmed") {
    return "Inscripto";
  }

  if (registration?.status === "in_review") {
    return "En revision";
  }

  if (registration?.status === "rejected") {
    return "Rechazada";
  }

  return "Solicitud enviada";
}

function getPaymentStatusLabel(status = "") {
  if (status === "approved") {
    return "Aprobado";
  }

  if (status === "in_review") {
    return "En revision";
  }

  if (status === "rejected") {
    return "Rechazado";
  }

  return "Pendiente";
}

function getRegistrationSidePlayerKey(registration = {}, side = "player1") {
  const directId = registration?.[`${side}Id`];

  if (directId) {
    return directId;
  }

  const playerName = String(registration?.[`${side}Name`] || "").trim();
  const paymentMatch = (Array.isArray(registration?.payments) ? registration.payments : []).find(
    (payment) => String(payment?.playerName || "").trim() === playerName && payment?.playerId
  );

  return paymentMatch?.playerId || `guest-${side}-${registration?.id || "registration"}`;
}

function buildEditablePartnerFromRegistration(registration = {}, playersSource = [], currentUserId = "") {
  const isCurrentUserPlayer2 =
    normalizeText(registration?.player2Id) === normalizeText(currentUserId);
  const partnerSide = isCurrentUserPlayer2 ? "player1" : "player2";
  const partnerName = String(
    (isCurrentUserPlayer2 ? registration?.player1Name : registration?.player2Name) || ""
  ).trim();

  // El compañero solo existe si hay un nombre real cargado: getRegistrationSidePlayerKey
  // siempre devuelve algo (hasta un id inventado) aunque no haya nadie, asi que no sirve
  // para decidir si mostrar un compañero ya seleccionado.
  if (!partnerName) {
    return null;
  }

  const partnerId = getRegistrationSidePlayerKey(registration, partnerSide);
  const matchedPlayer = playersSource.find(
    (player) => normalizeText(player?.id) === normalizeText(partnerId)
  );

  if (matchedPlayer) {
    return matchedPlayer;
  }

  const [nombre = partnerName, ...rest] = partnerName.split(/\s+/);

  return {
    id: partnerId || `guest-partner-${registration?.id || "registration"}`,
    nombre,
    apellido: rest.join(" "),
    categoria: "",
    ciudad: "",
    sexo: "Masculino",
  };
}

export default function TournamentRegistrationPanel({
  autoOpenAvailability = false,
  currentUser,
  editorRole = "player",
  initialPanel = "partner",
  onDirtyChange = () => {},
  onRegistrationCreated,
  registration,
  registrations = [],
  showFeedback = () => {},
  tournament,
  tournamentDayOptions,
}) {
  const [playersSource, setPlayersSource] = useState([]);
  const [playersLoading, setPlayersLoading] = useState(false);
  const [activePanel, setActivePanel] = useState(initialPanel || "partner");
  const [partnerQuery, setPartnerQuery] = useState("");
  const [selectedPartner, setSelectedPartner] = useState(null);
  const [availability, setAvailability] = useState({});
  const [availabilityEditorVisible, setAvailabilityEditorVisible] = useState(false);
  const [receiptAsset, setReceiptAsset] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [justSubmitted, setJustSubmitted] = useState(false);
  const [paymentTargetPlayerId, setPaymentTargetPlayerId] = useState("");
  const [paymentMethodByPlayer, setPaymentMethodByPlayer] = useState({});
  const [receiptAssetByPlayer, setReceiptAssetByPlayer] = useState({});
  const [player1Query, setPlayer1Query] = useState("");
  const [selectedPlayer1, setSelectedPlayer1] = useState(null);
  const [activePairSlot, setActivePairSlot] = useState("player1");
  const [playerPickerVisible, setPlayerPickerVisible] = useState(false);
  const [playerPickerQuery, setPlayerPickerQuery] = useState("");
  const [playerCategoryFilter, setPlayerCategoryFilter] = useState("");
  const [playerSexFilter, setPlayerSexFilter] = useState("");
  const [playerCityFilter, setPlayerCityFilter] = useState("");
  const [playerFilterVisible, setPlayerFilterVisible] = useState(false);
  const [pendingPairs, setPendingPairs] = useState([]);
  const [pairMeta, setPairMeta] = useState({});
  const confirmedListRef = useRef(null);
  const [activePairForAvailability, setActivePairForAvailability] = useState(null);
  const [expandedPairPaymentIndex, setExpandedPairPaymentIndex] = useState(null);
  const [maxPairsConfirm, setMaxPairsConfirm] = useState(null);
  const [guestModalVisible, setGuestModalVisible] = useState(false);
  const [guestTarget, setGuestTarget] = useState("player1");
  const [guestName, setGuestName] = useState("");
  const [guestLastName, setGuestLastName] = useState("");
  const [guestCategory, setGuestCategory] = useState("");
  const [guestSex, setGuestSex] = useState("Masculino");
  const [guestCategoryPickerVisible, setGuestCategoryPickerVisible] = useState(false);
  const [withdrawalModalVisible, setWithdrawalModalVisible] = useState(false);
  const isOrganizerEditing = editorRole === "organizer";
  const isOrganizerCreating = editorRole === "organizer_create";

  const currentPlayerRecord = useMemo(
    () =>
      playersSource.find((player) => normalizeText(player?.id) === normalizeText(currentUser?.uid)) || null,
    [currentUser?.uid, playersSource]
  );

  const registrationPayments = useMemo(
    () => (Array.isArray(registration?.payments) ? registration.payments.filter(Boolean) : []),
    [registration?.payments]
  );
  const isOrganizerPaymentEditor = isOrganizerCreating || isOrganizerEditing;
  const committedPaymentMethodByPlayer = useMemo(
    () =>
      registrationPayments.reduce((accumulator, payment) => {
        const paymentKey = payment?.playerId || payment?.userId;

        if (paymentKey) {
          accumulator[paymentKey] = payment?.method || "";
        }

        return accumulator;
      }, {}),
    [registrationPayments]
  );
  const hasUnsavedPaymentChanges =
    isOrganizerEditing &&
    Boolean(registration) &&
    !areSimpleObjectsEqual(paymentMethodByPlayer, committedPaymentMethodByPlayer);

  useEffect(() => {
    onDirtyChange(hasUnsavedPaymentChanges);
  }, [hasUnsavedPaymentChanges, onDirtyChange]);
  const tournamentMercadoPagoConfig = useMemo(
    () => normalizeMercadoPagoConfig(tournament?.mercadoPagoConfig),
    [tournament?.mercadoPagoConfig]
  );
  const tournamentMercadoPagoEnabled = useMemo(
    () =>
      tournamentMercadoPagoConfig.enabled === true &&
      tournamentMercadoPagoConfig.categories?.torneos !== false,
    [tournamentMercadoPagoConfig]
  );
  const availablePayments = useMemo(() => {
    if (isOrganizerPaymentEditor) {
      return registrationPayments;
    }

    return registrationPayments.filter((payment) => {
      const paymentPlayerId = payment?.playerId || payment?.userId || "";
      return normalizeText(paymentPlayerId) === normalizeText(currentUser?.uid);
    });
  }, [currentUser?.uid, isOrganizerPaymentEditor, registrationPayments]);

  const effectivePaymentPlayerId = paymentTargetPlayerId || currentUser?.uid || "";

  const currentPlayerPayment = useMemo(
    () =>
      availablePayments.find(
        (payment) =>
          normalizeText(payment?.playerId) === normalizeText(effectivePaymentPlayerId) ||
          normalizeText(payment?.userId) === normalizeText(effectivePaymentPlayerId)
      ) || null,
    [availablePayments, effectivePaymentPlayerId]
  );

  const hasExistingReceipt = Boolean(currentPlayerPayment?.receiptUrl);
  const canStartTournamentMercadoPagoPayment = useMemo(() => {
    if (isOrganizerPaymentEditor) {
      return false;
    }

    if (!registration?.id || !currentPlayerPayment) {
      return false;
    }

    const paymentStatus = String(currentPlayerPayment?.status || "").trim().toLowerCase();
    const mercadoPagoStatus = String(currentPlayerPayment?.mercadoPagoStatus || "")
      .trim()
      .toLowerCase();

    if (paymentStatus === "approved" || mercadoPagoStatus === "approved") {
      return false;
    }

    return tournamentMercadoPagoEnabled && Number(tournament?.entryFee || 0) > 0;
  }, [
    currentPlayerPayment,
    isOrganizerPaymentEditor,
    registration?.id,
    tournament?.entryFee,
    tournamentMercadoPagoEnabled,
  ]);
  const withdrawalStatus = registration?.withdrawalStatus || "none";
  const canRequestWithdrawal = Boolean(
    registration && !isOrganizerPaymentEditor && withdrawalStatus === "none"
  );
  const organizerPaymentParticipants = useMemo(() => {
    return [
      selectedPlayer1
        ? {
            key: selectedPlayer1.id,
            label: `Jugador 1 · ${getPlayerDisplayName(selectedPlayer1)}`,
          }
        : null,
      selectedPartner
        ? {
            key: selectedPartner.id,
            label: `Jugador 2 · ${getPlayerDisplayName(selectedPartner)}`,
          }
        : null,
    ].filter(Boolean);
  }, [selectedPartner, selectedPlayer1]);

  useEffect(() => {
    let isMounted = true;

    const loadPlayersDirectory = async () => {
      try {
        setPlayersLoading(true);
        const players = await listPlayers();

        if (!isMounted) {
          return;
        }

        setPlayersSource(players);
      } catch (error) {
        if (isMounted) {
          setPlayersSource([]);
        }
      } finally {
        if (isMounted) {
          setPlayersLoading(false);
        }
      }
    };

    loadPlayersDirectory();

    return () => {
      isMounted = false;
    };
  }, []);

  useEffect(() => {
    if (!["partner", "availability", "payments"].includes(initialPanel)) {
      return;
    }

    setActivePanel((current) => (current === initialPanel ? current : initialPanel));
  }, [initialPanel]);

  useEffect(() => {
    if (!autoOpenAvailability || initialPanel !== "availability") {
      return;
    }

    setAvailabilityEditorVisible(true);
  }, [autoOpenAvailability, initialPanel, registration?.id]);

  useEffect(() => {
    if (!availablePayments.length) {
      if (!isOrganizerPaymentEditor || !organizerPaymentParticipants.length) {
        setPaymentTargetPlayerId((current) => (current ? "" : current));
      }
      return;
    }

    if (
      paymentTargetPlayerId &&
      availablePayments.some(
        (payment) =>
          normalizeText(payment?.playerId) === normalizeText(paymentTargetPlayerId) ||
          normalizeText(payment?.userId) === normalizeText(paymentTargetPlayerId)
      )
    ) {
      return;
    }

    const defaultPaymentId =
      availablePayments[0]?.playerId || availablePayments[0]?.userId || currentUser?.uid || "";
    setPaymentTargetPlayerId((current) => (current === defaultPaymentId ? current : defaultPaymentId));
  }, [
    availablePayments,
    currentUser?.uid,
    isOrganizerPaymentEditor,
    organizerPaymentParticipants.length,
    paymentTargetPlayerId,
  ]);

  useEffect(() => {
    if (!isOrganizerPaymentEditor) {
      return;
    }

    if (
      paymentTargetPlayerId &&
      organizerPaymentParticipants.some(
        (participant) => normalizeText(participant.key) === normalizeText(paymentTargetPlayerId)
      )
    ) {
      return;
    }

    const nextTargetPlayerId = organizerPaymentParticipants[0]?.key || "";
    setPaymentTargetPlayerId((current) =>
      current === nextTargetPlayerId ? current : nextTargetPlayerId
    );
  }, [isOrganizerPaymentEditor, organizerPaymentParticipants, paymentTargetPlayerId]);

  useEffect(() => {
    const nextAvailability = registration?.availability || {};
    setAvailability((current) =>
      areSimpleObjectsEqual(current, nextAvailability) ? current : nextAvailability
    );

    const nextSelectedPlayer1 = registration
      ? {
          id: getRegistrationSidePlayerKey(registration, "player1"),
          nombre: registration.player1Name || "",
          apellido: "",
          categoria: currentPlayerRecord?.categoria || "",
          ciudad: currentPlayerRecord?.ciudad || "",
          sexo: currentPlayerRecord?.sexo || "Masculino",
          isGuest: !registration.player1Id,
        }
      : null;
    setSelectedPlayer1((current) =>
      arePartnerSelectionsEqual(current, nextSelectedPlayer1) ? current : nextSelectedPlayer1
    );

    const nextPlayer1Query = registration?.player1Name || "";
    setPlayer1Query((current) => (current === nextPlayer1Query ? current : nextPlayer1Query));
    const editablePartner = buildEditablePartnerFromRegistration(
      registration,
      playersSource,
      currentUser?.uid
    );
    setSelectedPartner((current) =>
      arePartnerSelectionsEqual(current, editablePartner) ? current : editablePartner
    );
    const nextPartnerQuery = editablePartner ? getPlayerDisplayName(editablePartner) : "";
    setPartnerQuery((current) => (current === nextPartnerQuery ? current : nextPartnerQuery));

    const nextReceiptAsset = currentPlayerPayment?.receiptUrl
      ? {
          fileName: currentPlayerPayment.receiptFileName || "comprobante",
          uri: currentPlayerPayment.receiptUrl,
        }
      : null;
    setReceiptAsset((current) => (areAssetsEqual(current, nextReceiptAsset) ? current : nextReceiptAsset));

    const nextPaymentMethodByPlayer = (Array.isArray(registration?.payments) ? registration.payments : []).reduce((accumulator, payment) => {
        const paymentKey = payment?.playerId || payment?.userId;

        if (paymentKey) {
          accumulator[paymentKey] = payment?.method || "";
        }

        return accumulator;
      }, {});
    setPaymentMethodByPlayer((current) =>
      areSimpleObjectsEqual(current, nextPaymentMethodByPlayer) ? current : nextPaymentMethodByPlayer
    );

    const nextReceiptAssetByPlayer = (Array.isArray(registration?.payments) ? registration.payments : []).reduce((accumulator, payment) => {
        const paymentKey = payment?.playerId || payment?.userId;

        if (paymentKey && payment?.receiptUrl) {
          accumulator[paymentKey] = {
            fileName: payment.receiptFileName || "comprobante",
            uri: payment.receiptUrl,
          };
        }

        return accumulator;
      }, {});
    setReceiptAssetByPlayer((current) =>
      areSimpleObjectsEqual(current, nextReceiptAssetByPlayer) ? current : nextReceiptAssetByPlayer
    );
  }, [
    currentPlayerPayment?.receiptFileName,
    currentPlayerPayment?.receiptUrl,
    currentUser?.uid,
    playersSource,
    registration,
  ]);

  useEffect(() => {
    if (pendingPairs.length > 0) {
      confirmedListRef.current?.scrollToEnd({ animated: true });
    }
  }, [pendingPairs.length]);

  const availabilityItems = useMemo(
    () => getTournamentAvailabilitySummaryItems(availability || {}, tournamentDayOptions),
    [availability, tournamentDayOptions]
  );

  const requiresTransferReceipt =
    Number(tournament?.entryFee || 0) > 0 &&
    (tournament?.paymentMethods || []).includes("transferencia") &&
    !tournamentMercadoPagoEnabled;
  const canSubmitManualPairRequest =
    !isOrganizerPaymentEditor &&
    tournament?.pairConfirmationMode === "manual" &&
    Boolean(selectedPartner);

  const occupiedPlayerIds = useMemo(() => {
    const pendingIds = pendingPairs.flatMap((pair) => [pair.player1?.id, pair.player2?.id]).filter(Boolean);

    return new Set([
      ...registrations
        .filter((entry) => entry?.withdrawalStatus !== "confirmed")
        .filter((entry) => entry.id !== registration?.id)
        .flatMap((entry) => [
          getRegistrationSidePlayerKey(entry, "player1"),
          getRegistrationSidePlayerKey(entry, "player2"),
        ])
        .filter(Boolean),
      ...pendingIds,
    ]);
  }, [pendingPairs, registration?.id, registrations]);

  const selectedPlayer1Id = selectedPlayer1?.id || "";

  const partnerSuggestions = useMemo(() => {
    const normalizedQuery = normalizeText(partnerQuery);

    // Sin busqueda todavia, no mostramos un recorte arbitrario de jugadores
    // (antes se mostraban siempre los primeros 8 sin ningun criterio claro,
    // y no habia forma de ver el resto): pedimos escribir para buscar.
    if (!normalizedQuery && !registration?.player2Id) {
      return [];
    }

    return playersSource
      .filter((player) => normalizeText(player.id) !== normalizeText(currentUser?.uid))
      .filter((player) => normalizeText(player.id) !== normalizeText(selectedPlayer1Id))
      .filter((player) => !occupiedPlayerIds.has(player.id))
      .filter((player) => {
        if (registration?.player2Id && normalizeText(player.id) === normalizeText(registration.player2Id)) {
          return true;
        }

        if (!normalizedQuery) {
          return true;
        }

        const haystack = [player.nombre, player.apellido, player.categoria, player.ciudad]
          .map(normalizeText)
          .join(" ");

        return haystack.includes(normalizedQuery);
      })
      .slice(0, 25)
      .map((player) => ({
        avatarUri: player?.foto || "",
        label: [player.categoria || "Categoria", player.ciudad || "Ciudad"].join(" · "),
        player,
        value: buildPartnerLabel(player) || player.nombre || "Jugador",
      }));
  }, [currentUser?.uid, occupiedPlayerIds, partnerQuery, playersSource, registration?.player2Id, selectedPlayer1Id]);

  const player1Suggestions = useMemo(() => {
    const normalizedQuery = normalizeText(player1Query);

    return playersSource
      .filter((player) => normalizeText(player.id) !== normalizeText(selectedPartner?.id))
      .filter((player) => !occupiedPlayerIds.has(player.id))
      .filter((player) => {
        if (registration?.player1Id && normalizeText(player.id) === normalizeText(registration.player1Id)) {
          return true;
        }

        if (!normalizedQuery) {
          return true;
        }

        const haystack = [player.nombre, player.apellido, player.categoria, player.ciudad]
          .map(normalizeText)
          .join(" ");

        return haystack.includes(normalizedQuery);
      })
      .slice(0, 8)
      .map((player) => ({
        avatarUri: player?.foto || "",
        label: [player.categoria || "Categoria", player.ciudad || "Ciudad"].join(" · "),
        player,
        value: buildPartnerLabel(player) || player.nombre || "Jugador",
      }));
  }, [occupiedPlayerIds, player1Query, playersSource, registration?.player1Id, selectedPartner?.id]);

  const playerCategoryOptions = useMemo(() => {
    return Array.from(
      new Set(playersSource.map((player) => String(player?.categoria || "").trim()).filter(Boolean))
    ).sort((left, right) => left.localeCompare(right));
  }, [playersSource]);

  const playerPickerResults = useMemo(() => {
    const normalizedQuery = normalizeText(playerPickerQuery);
    const otherSelectedId = activePairSlot === "player1" ? selectedPartner?.id : selectedPlayer1?.id;

    return playersSource
      .filter((player) => normalizeText(player?.id) !== normalizeText(otherSelectedId))
      .filter((player) => !occupiedPlayerIds.has(player.id))
      .filter((player) => !playerCategoryFilter || normalizeText(player?.categoria) === normalizeText(playerCategoryFilter))
      .filter((player) => !playerSexFilter || normalizeText(player?.sexo) === normalizeText(playerSexFilter))
      .filter((player) => !playerCityFilter || normalizeText(player?.ciudad).includes(normalizeText(playerCityFilter)))
      .filter((player) => {
        if (!normalizedQuery) {
          return true;
        }

        const haystack = [player.nombre, player.apellido, player.categoria, player.ciudad]
          .map(normalizeText)
          .join(" ");

        return haystack.includes(normalizedQuery);
      });
  }, [
    activePairSlot,
    occupiedPlayerIds,
    playerCategoryFilter,
    playerCityFilter,
    playerPickerQuery,
    playerSexFilter,
    playersSource,
    selectedPartner?.id,
    selectedPlayer1?.id,
  ]);

  const activeOrganizerReceiptAsset = receiptAssetByPlayer[effectivePaymentPlayerId] || null;
  const activeOrganizerPaymentMethod = paymentMethodByPlayer[effectivePaymentPlayerId] || "";
  const categoryWarning = useMemo(
    () =>
      buildCategoryWarning(
        tournament,
        isOrganizerCreating ? selectedPlayer1 : currentPlayerRecord,
        selectedPartner
      ),
    [currentPlayerRecord, isOrganizerCreating, selectedPartner, selectedPlayer1, tournament]
  );
  const organizerPaymentsReady = useMemo(() => {
    if (!isOrganizerPaymentEditor || !organizerPaymentParticipants.length) {
      return false;
    }

    return organizerPaymentParticipants.every((participant) =>
      Boolean(paymentMethodByPlayer[participant.key])
    );
  }, [isOrganizerPaymentEditor, organizerPaymentParticipants, paymentMethodByPlayer]);

  const registrationSteps = useMemo(() => {
    return [
      {
        key: "partner",
        title: isOrganizerCreating ? "Conformar pareja" : "Mi compañero",
        description: isOrganizerCreating
          ? selectedPlayer1 && selectedPartner
            ? "Pareja completa"
            : "Pareja pendiente"
          : selectedPartner
          ? getPlayerDisplayName(selectedPartner)
          : "Pareja pendiente",
        ready: isOrganizerCreating ? Boolean(selectedPlayer1 && selectedPartner) : Boolean(selectedPartner),
      },
      {
        key: "availability",
        title: "Disponibilidad",
        description: availabilityItems.length
          ? `${availabilityItems.length} dia${availabilityItems.length === 1 ? "" : "s"} cargado${availabilityItems.length === 1 ? "" : "s"}`
          : "Opcional",
        ready: availabilityItems.length > 0,
      },
      {
        key: "payments",
        title: "Pagos",
        description: isOrganizerPaymentEditor
          ? "Opcional"
          : tournamentMercadoPagoEnabled
          ? currentPlayerPayment?.status === "approved"
            ? "Pago aprobado"
            : currentPlayerPayment?.status === "in_review"
            ? "Pago en revision"
            : "Mercado Pago habilitado"
          : requiresTransferReceipt
          ? receiptAsset?.uri || hasExistingReceipt
            ? "Comprobante adjunto"
            : "Adjuntar comprobante"
          : "No requerido",
        ready: isOrganizerPaymentEditor
          ? organizerPaymentsReady
          : tournamentMercadoPagoEnabled
          ? currentPlayerPayment?.status === "approved"
          : !requiresTransferReceipt || Boolean(receiptAsset?.uri || hasExistingReceipt),
      },
    ];
  }, [
    availabilityItems,
    currentPlayerPayment?.status,
    hasExistingReceipt,
    isOrganizerCreating,
    isOrganizerPaymentEditor,
    organizerPaymentsReady,
    receiptAsset?.uri,
    requiresTransferReceipt,
    selectedPartner,
    selectedPlayer1,
    tournamentMercadoPagoEnabled,
  ]);

  const handleOpenPlayerPicker = (slotKey) => {
    setActivePairSlot(slotKey);
    setPlayerPickerQuery("");
    setPlayerCategoryFilter("");
    setPlayerSexFilter("");
    setPlayerCityFilter("");
    setPlayerFilterVisible(false);
    setPlayerPickerVisible(true);
  };

  const handleSelectPlayerForSlot = (slotKey, player) => {
    const label = getPlayerDisplayName(player);

    if (slotKey === "player1") {
      setSelectedPlayer1(player);
      setPlayer1Query(label);
      if (isOrganizerCreating) {
        setActivePairSlot("player2");
        setPlayerPickerQuery("");
        setPlayerCategoryFilter("");
        setPlayerSexFilter("");
        setPlayerFilterVisible(false);
        return;
      }
    } else {
      if (isOrganizerCreating) {
        setPendingPairs((prev) => [...prev, { player1: selectedPlayer1, player2: player }]);
        setSelectedPlayer1(null);
        setPlayer1Query("");
        setActivePairSlot("player1");
        setPlayerPickerQuery("");
        setPlayerCategoryFilter("");
        setPlayerSexFilter("");
        setPlayerFilterVisible(false);
        return;
      }

      setSelectedPartner(player);
      setPartnerQuery(label);
    }

    setPlayerPickerVisible(false);
  };

  const handlePickReceipt = async (receiptType = "any") => {
    const pickerType =
      receiptType === "pdf" ? "application/pdf" : receiptType === "image" ? "image/*" : "*/*";
    const result = await DocumentPicker.getDocumentAsync({
      copyToCacheDirectory: true,
      multiple: false,
      type: pickerType,
    });

    if (result.canceled) {
      return;
    }

    const asset = result.assets?.[0];

    if (!asset?.uri) {
      return;
    }

    const isSupported =
      receiptType === "pdf"
        ? isPdfReceipt(asset)
        : receiptType === "image"
        ? isImageReceipt(asset)
        : isSupportedReceipt(asset);

    if (!isSupported) {
      showFeedback(
        "Archivo no compatible",
        receiptType === "pdf"
          ? "Adjunta un comprobante en PDF."
          : receiptType === "image"
          ? "Adjunta un comprobante en imagen."
          : "Adjunta un comprobante en imagen o PDF.",
        "danger"
      );
      return;
    }

    const nextAsset = {
      fileName: asset.name || asset.fileName || `comprobante-${Date.now()}`,
      mimeType: asset.mimeType || "",
      uri: asset.uri,
    };

    if (isOrganizerPaymentEditor) {
      if (!effectivePaymentPlayerId) {
        return;
      }

      setReceiptAssetByPlayer((current) => ({
        ...current,
        [effectivePaymentPlayerId]: nextAsset,
      }));
      return;
    }

    setReceiptAsset(nextAsset);
  };

  const handleCreateGuestPlayer = () => {
    const trimmedName = String(guestName || "").trim();
    const trimmedLastName = String(guestLastName || "").trim();

    if (!trimmedName) {
      // Cerrar el modal de "Agregar jugador manual" antes de avisar: en iOS
      // el FeedbackModal (que vive en la screen) no puede presentarse arriba
      // de este Modal si se queda abierto.
      setGuestModalVisible(false);
      showFeedback("Falta el nombre", "Ingresa al menos el nombre del jugador manual.", "danger");
      return;
    }

    const guestPlayer = {
      id: `guest-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      nombre: trimmedName,
      apellido: trimmedLastName,
      categoria: guestCategory || tournament?.compositionConfig?.label || tournament?.compositionLabel || "",
      ciudad: "",
      sexo: guestSex,
      isGuest: true,
    };

    const resetGuest = () => {
      setGuestModalVisible(false);
      setGuestTarget("player1");
      setGuestName("");
      setGuestLastName("");
      setGuestCategory("");
      setGuestSex("Masculino");
    };

    if (guestTarget === "player1") {
      setSelectedPlayer1(guestPlayer);
      setPlayer1Query(buildPartnerLabel(guestPlayer) || guestPlayer.nombre);
      if (isOrganizerCreating) {
        resetGuest();
        setActivePairSlot("player2");
        setPlayerPickerQuery("");
        setPlayerCategoryFilter("");
        setPlayerSexFilter("");
        setPlayerFilterVisible(false);
        setPlayerPickerVisible(true);
        return;
      }
    } else {
      if (isOrganizerCreating) {
        setPendingPairs((prev) => [...prev, { player1: selectedPlayer1, player2: guestPlayer }]);
        setSelectedPlayer1(null);
        setPlayer1Query("");
        resetGuest();
        setActivePairSlot("player1");
        setPlayerPickerQuery("");
        setPlayerCategoryFilter("");
        setPlayerSexFilter("");
        setPlayerFilterVisible(false);
        setPlayerPickerVisible(true);
        return;
      }

      setSelectedPartner(guestPlayer);
      setPartnerQuery(buildPartnerLabel(guestPlayer) || guestPlayer.nombre);
    }

    setPlayerPickerVisible(false);
    resetGuest();
  };

  const handleStartTournamentMercadoPagoPayment = async () => {
    if (!registration?.id || !currentPlayerPayment) {
      showFeedback(
        "Falta la inscripcion",
        "Primero necesitamos una inscripcion guardada para iniciar el pago.",
        "warning"
      );
      return;
    }

    if (!canStartTournamentMercadoPagoPayment) {
      showFeedback(
        "Mercado Pago no disponible",
        "Este torneo todavia no tiene habilitado el cobro con Mercado Pago para este pago.",
        "warning"
      );
      return;
    }

    try {
      setSubmitting(true);
      const returnUrls = getMercadoPagoReturnUrls();
      const returnParams = {
        tournamentId: tournament?.id || "",
        registrationId: registration.id,
        playerId:
          currentPlayerPayment?.playerId || currentPlayerPayment?.userId || currentUser?.uid || "",
        source: "tournaments",
      };
      const checkout = await createTournamentMercadoPagoPreference({
        amount: Number(currentPlayerPayment?.amount || tournament?.entryFee || 0),
        tournamentId: tournament?.id || "",
        tournamentName: tournament?.name || "Torneo",
        organizerId: String(tournament?.organizerId || "").trim(),
        organizerName: String(tournament?.venueLabel || tournament?.organizerName || "").trim(),
        registrationId: registration.id,
        registrationLabel: registration?.pairLabel || "Inscripcion",
        playerId:
          currentPlayerPayment?.playerId || currentPlayerPayment?.userId || currentUser?.uid || "",
        playerLabel: currentPlayerPayment?.playerName || currentUser?.name || "Jugador",
        payerEmail: String(currentUser?.email || "").trim(),
        payerName: currentPlayerPayment?.playerName || currentUser?.name || "Jugador",
        successUrl: appendCheckoutQueryParams(returnUrls.successUrl, returnParams),
        failureUrl: appendCheckoutQueryParams(returnUrls.failureUrl, returnParams),
        pendingUrl: appendCheckoutQueryParams(returnUrls.pendingUrl, returnParams),
      });

      if (!checkout.checkoutUrl) {
        throw new Error("No pudimos obtener el link de pago de Mercado Pago.");
      }

      await persistPendingMercadoPagoCheckout({
        externalReference: checkout.externalReference || "",
        preferenceId: checkout.preferenceId,
        source: "tournaments",
        status: "pending",
        tournamentId: tournament?.id || "",
        registrationId: registration.id,
        playerId:
          currentPlayerPayment?.playerId || currentPlayerPayment?.userId || currentUser?.uid || "",
      });

      await Linking.openURL(checkout.checkoutUrl);
    } catch (error) {
      showFeedback(
        "No pudimos iniciar el pago",
        error?.message || "Intenta nuevamente en unos instantes.",
        "danger"
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleRequestWithdrawal = async () => {
    if (!registration?.id) {
      return;
    }

    try {
      setSubmitting(true);
      await requestTournamentRegistrationWithdrawal({
        tournamentId: tournament.id,
        registrationId: registration.id,
        requestedById: currentUser?.uid || "",
        requestedByName: currentUser?.name || "Jugador",
      });
      setWithdrawalModalVisible(false);
      await onRegistrationCreated?.();
      showFeedback(
        "Baja solicitada",
        "Tu solicitud de baja quedo enviada para que el organizador la confirme.",
        "success"
      );
    } catch (error) {
      showFeedback(
        "No pudimos solicitar la baja",
        error?.message || "Intenta nuevamente en unos instantes.",
        "danger"
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelWithdrawalRequest = async () => {
    if (!registration?.id) {
      return;
    }

    try {
      setSubmitting(true);
      await cancelTournamentRegistrationWithdrawal({
        tournamentId: tournament.id,
        registrationId: registration.id,
      });
      await onRegistrationCreated?.();
      showFeedback(
        "Pedido de baja cancelado",
        "La inscripcion vuelve a quedar activa dentro del torneo.",
        "success"
      );
    } catch (error) {
      showFeedback(
        "No pudimos cancelar la baja",
        error?.message || "Intenta nuevamente en unos instantes.",
        "danger"
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitRegistration = async ({ bypassMaxPairs = false, silent = false } = {}) => {
    if (!currentUser?.uid) {
      showFeedback(
        "Sesion requerida",
        "Necesitas iniciar sesion para inscribirte en un torneo.",
        "danger"
      );
      return false;
    }

    if (
      !isOrganizerPaymentEditor &&
      requiresTransferReceipt &&
      !receiptAsset?.uri &&
      !hasExistingReceipt &&
      !canSubmitManualPairRequest
    ) {
      showFeedback(
        "Falta comprobante",
        "Adjunta el comprobante antes de enviar la solicitud.",
        "danger"
      );
      return false;
    }

    if (isOrganizerCreating) {
      if (!pendingPairs.length) {
        showFeedback("Sin parejas", "Selecciona al menos una pareja para inscribir.", "danger");
        return false;
      }

      if (bypassMaxPairs !== true) {
        const maxPairs = Number(tournament?.maxPairs || 0);
        if (maxPairs > 0) {
          const activeCount = registrations.filter((r) => r.status !== "rejected").length;
          if (activeCount + pendingPairs.length > maxPairs) {
            const exceso = activeCount + pendingPairs.length - maxPairs;
            setMaxPairsConfirm({
              maxPairs,
              activeCount,
              adding: pendingPairs.length,
              exceso,
            });
            return false;
          }
        }
      }

      try {
        setSubmitting(true);

        for (let i = 0; i < pendingPairs.length; i++) {
          const pair = pendingPairs[i];
          const meta = pairMeta[i] || {};
          const p1 = pair.player1?.isGuest
            ? buildManualPlayerPayload(pair.player1)
            : buildPartnerPayload(pair.player1);
          const p2 = pair.player2?.isGuest
            ? buildManualPlayerPayload(pair.player2)
            : buildPartnerPayload(pair.player2);

          const pairPaymentsOverride = meta.paymentMethod
            ? [p1, p2]
                .filter((p) => p?.playerId)
                .map((p) => ({ playerId: p.playerId, userId: p.userId, method: meta.paymentMethod }))
            : [];

          await registerPairToTournament(tournament.id, {
            allowGuestPlayers: true,
            availability: meta.availability || [],
            bypassMaxPairs,
            organizerConfirmed: true,
            paymentsOverride: pairPaymentsOverride,
            player1: p1,
            player2: p2,
          });

          const hasAvailability = Array.isArray(meta.availability) && meta.availability.length > 0;
          const pushTitle = tournament?.venueLabel || currentUser?.name || "Organizador";

          await Promise.all(
            [p1, p2]
              .filter((player) => player?.userId)
              .map((player) =>
                sendChatMessage({
                  currentUserId: currentUser?.uid,
                  currentUserName: currentUser?.name || "Organizador",
                  otherUserId: player.userId,
                  otherUserName: player.name || "Jugador",
                  text: buildTournamentWelcomeMessage({
                    tournament,
                    playerName: player.name,
                    hasAvailability,
                  }),
                  pushTitle,
                }).catch(() => null)
              )
          );
        }

        await onRegistrationCreated?.();
        setPendingPairs([]);
        setPairMeta({});

        showFeedback(
          "Inscripciones cargadas",
          pendingPairs.length === 1
            ? "La pareja fue inscripta exitosamente."
            : `${pendingPairs.length} parejas inscriptas exitosamente.`,
          "success"
        );

        return true;
      } catch (error) {
        showFeedback(
          "No pudimos cargar las parejas",
          error?.message || "Intenta nuevamente en unos instantes.",
          "danger"
        );

        return false;
      } finally {
        setSubmitting(false);
      }
    }

    try {
      setSubmitting(true);

      const player1Payload = buildCurrentPlayerPayload(currentUser, currentPlayerRecord);
      const player2Payload = selectedPartner
        ? selectedPartner?.isGuest
          ? buildManualPlayerPayload(selectedPartner)
          : buildPartnerPayload(selectedPartner)
        : null;
      const paymentsOverride = isOrganizerPaymentEditor
        ? [player1Payload, player2Payload]
            .filter((player) => player?.playerId)
            .map((player) => ({
              playerId: player.playerId,
              userId: player.userId,
              method: paymentMethodByPlayer[player.playerId] || "",
            }))
        : [];

      if (!player1Payload) {
        showFeedback("Falta jugador principal", "Selecciona o crea el jugador principal de la pareja.", "danger");
        setSubmitting(false);
        return false;
      }

      const savedRegistration = registration
        ? await updateTournamentRegistration(tournament.id, registration.id, {
            allowGuestPlayers: isOrganizerEditing || isOrganizerCreating,
            availability,
            paymentsOverride,
            player1: player1Payload,
            player2: player2Payload,
          })
        : await registerPairToTournament(tournament.id, {
            allowGuestPlayers: isOrganizerCreating,
            availability,
            organizerConfirmed: isOrganizerCreating,
            paymentsOverride,
            player1: player1Payload,
            player2: player2Payload,
          });

      if (isOrganizerPaymentEditor) {
        const organizerReceipts = Object.entries(receiptAssetByPlayer).filter(([, asset]) => asset?.uri);

        for (const [playerId, asset] of organizerReceipts) {
          const existingPayment = availablePayments.find(
            (payment) =>
              normalizeText(payment?.playerId) === normalizeText(playerId) ||
              normalizeText(payment?.userId) === normalizeText(playerId)
          );

          if (asset.uri && asset.uri !== existingPayment?.receiptUrl) {
            await uploadTournamentPaymentReceipt({
              tournamentId: tournament.id,
              registrationId: savedRegistration.id,
              playerId,
              receiptUri: asset.uri,
              fileName: asset.fileName,
              method: paymentMethodByPlayer[playerId] || "transferencia",
              uploadedBy: "organizer",
              uploadedByName: "Organizador",
            });
          }
        }
      } else if (
        receiptAsset?.uri &&
        Number(tournament?.entryFee || 0) > 0 &&
        receiptAsset.uri !== currentPlayerPayment?.receiptUrl
      ) {
        await uploadTournamentPaymentReceipt({
          tournamentId: tournament.id,
          registrationId: savedRegistration.id,
          playerId: effectivePaymentPlayerId,
          receiptUri: receiptAsset.uri,
          fileName: receiptAsset.fileName,
          method: "transferencia",
          uploadedBy: isOrganizerEditing ? "organizer" : currentUser.uid,
          uploadedByName: isOrganizerEditing ? "Organizador" : currentUser.name || "Jugador",
        });
      }

      await onRegistrationCreated?.();

      if (!registration && !isOrganizerCreating && !silent) {
        setJustSubmitted(true);
      }

      showFeedback(
        registration
          ? "Inscripcion actualizada"
          : isOrganizerCreating
          ? "Inscripcion cargada exitosamente"
          : "Inscripcion enviada",
        registration
          ? "Tus cambios ya quedaron guardados en el torneo."
          : isOrganizerCreating
          ? ""
          : selectedPartner
          ? "El organizador va a revisar tu solicitud. Pronto puede ser confirmada."
          : "El organizador va a revisar tu solicitud. Pronto puede ser confirmada.",
        "success"
      );

      return true;
    } catch (error) {
      showFeedback(
        registration ? "No pudimos actualizar la inscripcion" : "No pudimos registrar la solicitud",
        error?.message || "Intenta nuevamente en unos instantes.",
        "danger"
      );

      return false;
    } finally {
      setSubmitting(false);
    }
  };

  const registrationIsOpen = tournament?.status === "registration_open";
  const showClosedNotice = !registration && !isOrganizerCreating && !registrationIsOpen;

  // Pasos guiados (1-2-3) para el jugador que se inscribe solo. El
  // organizador (creando o editando) sigue viendo las 3 pestañas libres.
  const isGuidedPlayerFlow = !isOrganizerPaymentEditor;
  const stepNumber = activePanel === "payments" ? 3 : activePanel === "availability" ? 2 : 1;
  const entryFeeAmount = Number(tournament?.entryFee || 0);
  const paymentStepHint =
    tournament?.pairConfirmationMode === "none"
      ? "🎾 ¡Ya estás inscripto al torneo! A disfrutarlo."
      : entryFeeAmount <= 0
      ? "Este torneo no tiene costo de inscripcion."
      : tournament?.pairConfirmationMode === "both_paid"
      ? `Para quedar confirmados, tienen que pagar los dos integrantes de la pareja ($${entryFeeAmount} cada uno).`
      : tournament?.pairConfirmationMode === "one_paid"
      ? `Alcanza con que uno de los dos pague la inscripcion ($${entryFeeAmount}) para quedar confirmados.`
      : `El pago es opcional en este paso ($${entryFeeAmount}): el organizador va a confirmar la inscripcion manualmente.`;
  const paymentActionHint =
    entryFeeAmount <= 0
      ? ""
      : !registration
      ? "Primero envia la solicitud. Despues vas a poder pagar con Mercado Pago o subir el comprobante de la transferencia desde esta misma pantalla."
      : tournamentMercadoPagoEnabled
      ? ""
      : "No te olvides de subir el comprobante de tu transferencia aqui abajo para que el organizador pueda confirmar el pago.";

  const submitButtonTitle = registration
    ? submitting
      ? "GUARDANDO..."
      : "GUARDAR CAMBIOS"
    : isOrganizerCreating
    ? submitting
      ? "CARGANDO..."
      : pendingPairs.length > 1
      ? `CARGAR ${pendingPairs.length} PAREJAS`
      : "CARGAR PAREJA"
    : submitting
    ? "ENVIANDO..."
    : "ENVIAR SOLICITUD";

  return (
    <View style={styles.tabBody}>
      <View style={styles.blockCard}>
        <Text style={styles.blockTitleCentered}>INSCRIPCION</Text>
        {isOrganizerEditing && registration?.pairLabel ? (
          <View style={styles.editingPairBadge}>
            <Ionicons color={colors.primaryDark} name="people-outline" size={14} />
            <Text numberOfLines={1} style={styles.editingPairBadgeText}>
              {registration.pairLabel}
            </Text>
          </View>
        ) : null}
        {!isOrganizerCreating ? (
          <Text style={styles.blockTextCentered}>
            {showClosedNotice
              ? tournament?.status === "registration_closed"
                ? "El organizador cerro las inscripciones para este torneo. Ya no se pueden anotar nuevas parejas."
                : "El organizador todavia no abrio las inscripciones para este torneo."
              : registration
              ? isOrganizerEditing
                ? "Edita la pareja, los pagos y la disponibilidad de esta inscripcion."
                : "Edita tu compañero, pago y disponibilidad cuando lo necesites."
              : stepNumber === 1
              ? "Elegi con quien vas a jugar este torneo."
              : stepNumber === 2
              ? "Contanos tus horarios disponibles para jugar. Es opcional."
              : "Revisa el pago de la inscripcion antes de enviarla."}
          </Text>
        ) : null}

        {showClosedNotice ? (
          <View style={styles.closedNoticeCard}>
            <Ionicons color="#B66A16" name="lock-closed-outline" size={20} />
            <Text style={styles.closedNoticeText}>
              {tournament?.status === "registration_closed" ? "Inscripciones cerradas" : "Inscripciones aun no abiertas"}
            </Text>
          </View>
        ) : null}

        {!showClosedNotice && isGuidedPlayerFlow ? (
          <View style={styles.stepProgressWrap}>
            <Text style={styles.stepProgressLabel}>PASO {stepNumber} DE 3</Text>
            <View style={styles.stepSegmentsRow}>
              {["Compañero", "Disponibilidad", "Pago"].map((label, index) => {
                const step = index + 1;
                const isPassed = step < stepNumber;
                const stepHasContent =
                  step === 1 ? Boolean(selectedPartner) : step === 2 ? availabilityItems.length > 0 : true;
                const isDone = isPassed && stepHasContent;
                const isSkipped = isPassed && !stepHasContent;
                const isActive = step === stepNumber;

                return (
                  <View key={label} style={styles.stepSegmentItem}>
                    <View
                      style={[
                        styles.stepSegmentBar,
                        (isPassed || isActive) && styles.stepSegmentBarActive,
                      ]}
                    />
                    <Text
                      numberOfLines={1}
                      style={[styles.stepSegmentLabel, isActive && styles.stepSegmentLabelActive]}
                    >
                      {isDone ? "✓ " : isSkipped ? "✗ " : ""}
                      {label}
                    </Text>
                  </View>
                );
              })}
            </View>
          </View>
        ) : null}

        {registration && !isOrganizerCreating ? (
          <View style={styles.registrationStatusCard}>
            <Text style={styles.registrationStatusLabel}>Estado actual</Text>
            <Text
              style={[
                styles.registrationStatusValue,
                withdrawalStatus === "confirmed"
                  ? styles.registrationStatusValueMuted
                  : withdrawalStatus === "requested"
                  ? styles.registrationStatusValueReview
                  : registration?.status === "confirmed"
                  ? styles.registrationStatusValueConfirmed
                  : null,
              ]}
            >
              {getRegistrationStatusLabel(registration)}
            </Text>
          </View>
        ) : null}

        {registration && !isOrganizerPaymentEditor ? (
          <View style={styles.withdrawalActionWrap}>
            {canRequestWithdrawal ? (
              <Pressable
                onPress={() => setWithdrawalModalVisible(true)}
                style={({ pressed }) => [
                  styles.withdrawalButton,
                  pressed ? styles.withdrawalButtonPressed : null,
                ]}
              >
                <Text style={styles.withdrawalButtonText}>Solicitar baja</Text>
              </Pressable>
            ) : withdrawalStatus === "requested" ? (
              <Pressable
                onPress={handleCancelWithdrawalRequest}
                style={({ pressed }) => [
                  styles.withdrawalChip,
                  styles.withdrawalChipRequested,
                  pressed ? styles.withdrawalButtonPressed : null,
                ]}
              >
                <Ionicons
                  color="#2D5B8C"
                  name="refresh-outline"
                  size={14}
                />
                <Text
                  style={[
                    styles.withdrawalChipText,
                    styles.withdrawalChipTextRequested,
                  ]}
                >
                  Cancelar pedido de baja
                </Text>
              </Pressable>
            ) : withdrawalStatus !== "none" ? (
              <View
                style={[
                  styles.withdrawalChip,
                  withdrawalStatus === "confirmed"
                    ? styles.withdrawalChipConfirmed
                    : styles.withdrawalChipRequested,
                ]}
              >
                <Ionicons
                  color="#0F5F36"
                  name="checkmark-circle"
                  size={14}
                />
                <Text
                  style={[
                    styles.withdrawalChipText,
                    styles.withdrawalChipTextConfirmed,
                  ]}
                >
                  Baja confirmada
                </Text>
              </View>
            ) : null}
          </View>
        ) : null}

        {!isOrganizerEditing || showClosedNotice ? null : (
          <View style={styles.stepProgressWrap}>
            <View style={styles.stepSegmentsRow}>
              {registrationSteps.map((step) => {
                const isActive = activePanel === step.key;

                return (
                  <Pressable
                    key={step.key}
                    onPress={() => setActivePanel(step.key)}
                    style={styles.stepSegmentItem}
                  >
                    <View
                      style={[
                        styles.stepSegmentBar,
                        (step.ready || isActive) && styles.stepSegmentBarActive,
                      ]}
                    />
                    <Text
                      numberOfLines={1}
                      style={[styles.stepSegmentLabel, isActive && styles.stepSegmentLabelActive]}
                    >
                      {step.ready ? "✓ " : ""}
                      {step.title}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        )}
      </View>

      {!showClosedNotice && (isOrganizerCreating || activePanel === "partner") ? (
        <View style={styles.blockCard}>
          {isGuidedPlayerFlow ? (
            <View style={styles.stepIconBadge}>
              <Ionicons color={colors.primaryDark} name="people" size={22} />
            </View>
          ) : null}
          {isOrganizerCreating ? (
            <Text style={styles.blockTitleCentered}>CONFORMAR PAREJA</Text>
          ) : (
            <View style={styles.partnerSearchTitleRow}>
              <Text style={styles.blockTitleCentered}>BUSCA Y SELECCIONA TU COMPAÑERO</Text>
              <Ionicons color={colors.primaryDark} name="arrow-down-outline" size={16} />
            </View>
          )}
          {isOrganizerCreating ? (
            <View style={styles.organizerPairSection}>
              {pendingPairs.map((pair, index) => {
                const meta = pairMeta[index] || {};
                const availCount = (meta.availability || []).length;
                return (
                  <View key={index} style={styles.confirmedPairCard}>
                    <View style={styles.confirmedPairHeader}>
                      <Ionicons color="#1D7A34" name="checkmark-circle" size={15} />
                      <Text style={styles.confirmedPairLabel}>Pareja {index + 1}</Text>
                      <Pressable
                        onPress={() => {
                          setPendingPairs((prev) => prev.filter((_, i) => i !== index));
                          // pairMeta esta indexado por posicion en pendingPairs, no por un id
                          // estable. Al borrar una pareja que no es la ultima, hay que
                          // reacomodar las claves de las que quedan despues (restarles 1),
                          // si no su disponibilidad/metodo de pago queda asignado a la
                          // posicion vieja y se desalinea con la pareja que ahora ocupa ese
                          // lugar en la lista.
                          setPairMeta((prev) => {
                            const next = {};
                            Object.entries(prev).forEach(([key, value]) => {
                              const keyIndex = Number(key);
                              if (keyIndex < index) {
                                next[keyIndex] = value;
                              } else if (keyIndex > index) {
                                next[keyIndex - 1] = value;
                              }
                            });
                            return next;
                          });
                          setExpandedPairPaymentIndex((current) => {
                            if (current === null || current === index) {
                              return null;
                            }
                            return current > index ? current - 1 : current;
                          });
                        }}
                        style={styles.confirmedPairDelete}
                      >
                        <Ionicons color="#B24343" name="trash-outline" size={14} />
                      </Pressable>
                    </View>
                    <Text numberOfLines={1} style={styles.confirmedPairNames}>
                      <Text style={styles.confirmedPairSlotLabel}>J1 </Text>
                      {getPlayerDisplayName(pair.player1)}
                    </Text>
                    <Text numberOfLines={1} style={styles.confirmedPairNames}>
                      <Text style={styles.confirmedPairSlotLabel}>J2 </Text>
                      {getPlayerDisplayName(pair.player2)}
                    </Text>

                    <View style={styles.pairMetaRow}>
                      <Pressable
                        onPress={() => {
                          setActivePairForAvailability(index);
                          setAvailabilityEditorVisible(true);
                        }}
                        style={[styles.pairMetaButton, availCount > 0 && styles.pairMetaButtonActive]}
                      >
                        <Ionicons
                          color={availCount > 0 ? "#1A7F5A" : colors.muted}
                          name="calendar-outline"
                          size={13}
                        />
                        <Text style={[styles.pairMetaButtonText, availCount > 0 && styles.pairMetaButtonTextActive]}>
                          {availCount > 0 ? `${availCount} día${availCount === 1 ? "" : "s"}` : "Disponibilidad"}
                        </Text>
                      </Pressable>

                      <Pressable
                        onPress={() => setExpandedPairPaymentIndex((v) => v === index ? null : index)}
                        style={[styles.pairMetaButton, meta.paymentMethod && styles.pairMetaButtonActive]}
                      >
                        <Ionicons
                          color={meta.paymentMethod ? "#1A7F5A" : colors.muted}
                          name="card-outline"
                          size={13}
                        />
                        <Text style={[styles.pairMetaButtonText, meta.paymentMethod && styles.pairMetaButtonTextActive]}>
                          {meta.paymentMethod === "efectivo" ? "Efectivo" : meta.paymentMethod === "transferencia" ? "Transferencia" : "Pago"}
                        </Text>
                      </Pressable>
                    </View>

                    {expandedPairPaymentIndex === index ? (
                      <View style={styles.pairMetaPaymentRow}>
                        {[{ key: "efectivo", label: "Efectivo" }, { key: "transferencia", label: "Transferencia" }].map((opt) => (
                          <Pressable
                            key={opt.key}
                            onPress={() => setPairMeta((prev) => ({
                              ...prev,
                              [index]: { ...(prev[index] || {}), paymentMethod: meta.paymentMethod === opt.key ? "" : opt.key },
                            }))}
                            style={[styles.pairMetaPaymentChip, meta.paymentMethod === opt.key && styles.pairMetaPaymentChipActive]}
                          >
                            <Text style={[styles.pairMetaPaymentChipText, meta.paymentMethod === opt.key && styles.pairMetaPaymentChipTextActive]}>
                              {opt.label}
                            </Text>
                          </Pressable>
                        ))}
                      </View>
                    ) : null}
                  </View>
                );
              })}

              {selectedPlayer1 && !pendingPairs.length ? (
                <View style={styles.pairSlotsColumn}>
                  <View style={styles.organizerPlayerCard}>
                    <View style={styles.pairSlotHeader}>
                      <Text style={styles.organizerPlayerLabel}>Jugador 1</Text>
                      <Ionicons color="#1D7A34" name="checkmark-circle" size={18} />
                    </View>
                    <Text numberOfLines={2} style={styles.organizerPlayerName}>
                      {getPlayerDisplayName(selectedPlayer1)}
                    </Text>
                    <View style={styles.organizerPlayerActions}>
                      <Pressable
                        onPress={() => handleOpenPlayerPicker("player2")}
                        style={styles.organizerAddButton}
                      >
                        <Text style={styles.organizerAddButtonText}>AGREGAR JUGADOR 2</Text>
                      </Pressable>
                      <Pressable
                        onPress={() => { setSelectedPlayer1(null); setPlayer1Query(""); }}
                        style={styles.deletePlayerIconButton}
                      >
                        <Ionicons color="#B24343" name="trash" size={16} />
                      </Pressable>
                    </View>
                  </View>
                </View>
              ) : null}

              {!selectedPlayer1 ? (
                <Pressable
                  onPress={() => handleOpenPlayerPicker("player1")}
                  style={styles.addPairButton}
                >
                  <Ionicons color="#1A7F5A" name="people-outline" size={20} />
                  <Text style={styles.addPairButtonText}>
                    {pendingPairs.length > 0 ? "AGREGAR OTRA PAREJA" : "SELECCIONAR PAREJA"}
                  </Text>
                </Pressable>
              ) : null}

              {categoryWarning ? (
                <View style={styles.categoryWarningCard}>
                  <Ionicons color="#A15B00" name="alert-circle-outline" size={18} />
                  <Text style={styles.categoryWarningText}>{categoryWarning}</Text>
                </View>
              ) : null}
            </View>
          ) : (
            !selectedPartner ? (
              <AutocompleteField
                label="Buscar jugador registrado"
                onChangeText={(value) => {
                  setPartnerQuery(value);

                  if (!value) {
                    setSelectedPartner(null);
                  }
                }}
                onSelect={(item) => {
                  setSelectedPartner(item.player);
                  setPartnerQuery(getPlayerDisplayName(item.player));
                  if (isGuidedPlayerFlow) {
                    setActivePanel("availability");
                  }
                }}
                placeholder="Nombre, categoria o ciudad"
                showSuggestions={!selectedPartner && partnerSuggestions.length > 0}
                suggestions={partnerSuggestions}
                value={partnerQuery}
              />
            ) : null
          )}

          {!isOrganizerCreating && !selectedPartner && !playersLoading ? (
            <Pressable
              onPress={() => {
                setGuestTarget("player2");
                setGuestModalVisible(true);
              }}
              style={styles.partnerNotInAppButton}
            >
              <Text style={styles.partnerNotInAppButtonText}>¿Tu compañero no está en la app?</Text>
            </Pressable>
          ) : null}

          {playersLoading ? (
            <Text style={styles.blockText}>Cargando jugadores registrados...</Text>
          ) : null}

          {!isOrganizerCreating && selectedPartner ? (
            <View style={styles.selectedPartnerCard}>
              <View style={styles.selectedPartnerCopy}>
                <Text style={styles.selectedPartnerTitle}>
                  {buildPartnerLabel(selectedPartner) || selectedPartner.nombre}
                </Text>
                <Text style={styles.selectedPartnerSubtitle}>
                  {[selectedPartner.categoria, selectedPartner.ciudad].filter(Boolean).join(" - ") ||
                    "Jugador seleccionado"}
                </Text>
              </View>
              <Pressable
                onPress={() => {
                  setSelectedPartner(null);
                  setPartnerQuery("");
                }}
              >
                <Text style={styles.selectedPartnerRemove}>Quitar</Text>
              </Pressable>
            </View>
          ) : null}

          {isGuidedPlayerFlow && selectedPartner ? (
            <View style={styles.stepNavRow}>
              <AppButton
                onPress={() => setActivePanel("availability")}
                style={styles.stepNavButton}
                title="SIGUIENTE"
              />
            </View>
          ) : null}
        </View>
      ) : null}

      {!showClosedNotice && !isOrganizerCreating && activePanel === "availability" ? (
        <View style={styles.blockCard}>
          {isGuidedPlayerFlow ? (
            <View style={styles.stepIconBadge}>
              <Ionicons color={colors.primaryDark} name="calendar" size={22} />
            </View>
          ) : null}
          <Text style={styles.blockTitleCentered}>DISPONIBILIDAD</Text>
          <Text style={styles.blockTextCentered}>
            {isGuidedPlayerFlow
              ? "Contanos los horarios en los que pueden jugar. Te recomendamos cargar al menos 5 horas entre los dias del torneo para que el organizador pueda armar mejor las zonas. Es opcional, podes avanzar sin cargar nada."
              : "Si queres, podes cargar horarios para que el organizador pueda acomodar mejor el torneo."}
          </Text>
          <AvailabilitySummary
            emptyText="Todavia no cargaste disponibilidad para este torneo."
            items={availabilityItems}
          />
          <AppButton
            onPress={() => setAvailabilityEditorVisible(true)}
            style={styles.sectionButton}
            title={availabilityItems.length ? "EDITAR DISPONIBILIDAD" : "CARGAR DISPONIBILIDAD"}
            variant="secondary"
          />
          {isGuidedPlayerFlow ? (
            <View style={styles.stepNavRow}>
              <AppButton
                onPress={() => setActivePanel("partner")}
                style={styles.stepNavButton}
                title="ATRAS"
                variant="secondary"
              />
              <AppButton
                disabled={submitting}
                onPress={async () => {
                  if (tournament?.availabilityRequired && availabilityItems.length === 0) {
                    showFeedback(
                      "Falta disponibilidad",
                      "El organizador exige cargar al menos un horario antes de continuar.",
                      "danger"
                    );
                    return;
                  }

                  if (!tournamentMercadoPagoEnabled || registration) {
                    setActivePanel("payments");
                    return;
                  }

                  const success = await handleSubmitRegistration({ silent: true });
                  if (success) {
                    setActivePanel("payments");
                  }
                }}
                style={styles.stepNavButton}
                title="SIGUIENTE"
              />
            </View>
          ) : null}
        </View>
      ) : null}

      {!showClosedNotice && !isOrganizerCreating && activePanel === "payments" ? (
        <View style={styles.blockCard}>
          {isGuidedPlayerFlow ? (
            <View style={styles.stepIconBadge}>
              <Ionicons color={colors.primaryDark} name="card" size={22} />
            </View>
          ) : null}
          <Text style={styles.blockTitleCentered}>PAGOS</Text>
          {isGuidedPlayerFlow ? (
            <View style={styles.paymentHintCard}>
              <Ionicons color={colors.primaryDark} name="information-circle" size={18} />
              <Text style={styles.paymentHintText}>
                {paymentStepHint}
                {paymentActionHint ? `\n\n${paymentActionHint}` : ""}
              </Text>
            </View>
          ) : null}
          {isOrganizerEditing && hasUnsavedPaymentChanges ? (
            <View style={styles.unsavedPaymentBanner}>
              <Ionicons color="#B66A16" name="alert-circle-outline" size={16} />
              <Text style={styles.unsavedPaymentBannerText}>
                Tenes cambios de pago sin guardar. Toca "{submitButtonTitle}" antes de salir.
              </Text>
            </View>
          ) : null}
          {isOrganizerPaymentEditor ? (
            <>
              {organizerPaymentParticipants.length ? (
                <View style={styles.organizerPaymentCards}>
                  {organizerPaymentParticipants.map((participant) => {
                    const participantMethod = paymentMethodByPlayer[participant.key] || "";
                    const participantReceipt = receiptAssetByPlayer[participant.key]?.uri;

                    return (
                      <View key={participant.key} style={styles.organizerPaymentSimpleCard}>
                        <View style={styles.organizerPaymentCardHeader}>
                          <View style={styles.organizerPaymentCardTitleRow}>
                            <Ionicons color={colors.primaryDark} name="cash-outline" size={18} />
                            <Text style={styles.organizerPaymentSimpleTitle}>{participant.label}</Text>
                          </View>
                          {participantReceipt ? (
                            <Ionicons color="#1D7A34" name="checkmark-circle" size={18} />
                          ) : null}
                        </View>
                        <View style={styles.organizerPaymentInlineMethods}>
                          {[
                            { key: "efectivo", label: "EFECTIVO" },
                            { key: "transferencia", label: "TRANSFERENCIA" },
                          ].map((option) => {
                            const isMethodSelected = participantMethod === option.key;

                            return (
                              <Pressable
                                key={option.key}
                                onPress={() => {
                                  setPaymentMethodByPlayer((current) => {
                                    const currentValue = current[participant.key] || "";
                                    return {
                                      ...current,
                                      [participant.key]: currentValue === option.key ? "" : option.key,
                                    };
                                  });
                                }}
                                style={[
                                  styles.organizerInlineMethodButton,
                                  isMethodSelected ? styles.organizerInlineMethodButtonActive : null,
                                ]}
                              >
                                <Text
                                  style={[
                                    styles.organizerInlineMethodButtonText,
                                    isMethodSelected ? styles.organizerInlineMethodButtonTextActive : null,
                                  ]}
                                >
                                  {option.label}
                                </Text>
                              </Pressable>
                            );
                          })}
                        </View>
                        {participantMethod === "transferencia" ? (
                          <Pressable
                            onPress={() => {
                              setPaymentTargetPlayerId(participant.key);
                              handlePickReceipt();
                            }}
                            style={styles.organizerReceiptButton}
                          >
                            <Text style={styles.organizerReceiptButtonText}>
                              {participantReceipt ? "CAMBIAR COMPROBANTE" : "CARGAR COMPROBANTE"}
                            </Text>
                          </Pressable>
                        ) : null}
                      </View>
                    );
                  })}
                </View>
              ) : null}
              {!organizerPaymentParticipants.length ? (
                <View style={styles.registrationHintCard}>
                  <Ionicons color={colors.primaryDark} name="people-outline" size={18} />
                  <Text style={styles.registrationHintText}>
                    Primero conforma la pareja para cargar los pagos por jugador.
                  </Text>
                </View>
              ) : null}
            </>
          ) : null}
          {!isOrganizerPaymentEditor && currentPlayerPayment?.status ? (
            <Text style={styles.paymentStatusText}>
              Estado del pago: {getPaymentStatusLabel(currentPlayerPayment.status)}
            </Text>
          ) : null}
          {!isOrganizerPaymentEditor && canStartTournamentMercadoPagoPayment ? (
            <Pressable
              disabled={submitting}
              onPress={handleStartTournamentMercadoPagoPayment}
              style={({ pressed }) => [
                styles.mpPayButton,
                pressed && !submitting ? { opacity: 0.85 } : null,
              ]}
            >
              <Ionicons color="#1A7F5A" name="wallet-outline" size={18} />
              <Text style={styles.mpPayButtonText}>
                {submitting ? "Abriendo..." : "Pagar con Mercado Pago"}
              </Text>
            </Pressable>
          ) : null}
          {tournamentMercadoPagoEnabled ? null : requiresTransferReceipt ? (
            <>
              <Text style={styles.blockTextCentered}>
                Alias: {tournament?.paymentAlias || "Alias a confirmar por organizador"}
              </Text>
              <Text style={styles.receiptSectionTitle}>CARGAR COMPROBANTE DE TRANSFERENCIA</Text>
              {availablePayments.length > 1 ? (
                <View style={styles.paymentTargetsRow}>
                  {availablePayments.map((payment) => {
                    const targetId = payment.playerId || payment.userId || "";
                    const isSelected =
                      normalizeText(targetId) === normalizeText(effectivePaymentPlayerId);

                    return (
                      <Pressable
                        key={targetId || payment.playerName}
                        onPress={() => setPaymentTargetPlayerId(targetId)}
                        style={[
                          styles.paymentTargetChip,
                          isSelected ? styles.paymentTargetChipActive : null,
                        ]}
                      >
                        <Text
                          style={[
                            styles.paymentTargetChipText,
                            isSelected ? styles.paymentTargetChipTextActive : null,
                          ]}
                        >
                          {payment.playerName}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              ) : null}
              {currentPlayerPayment?.status ? (
                <Text style={styles.paymentStatusText}>
                  Estado del comprobante: {getPaymentStatusLabel(currentPlayerPayment.status)}
                </Text>
              ) : null}
              {receiptAsset?.uri ? (
                <View style={styles.receiptPreviewCard}>
                  {isPdfReceipt(receiptAsset) ? (
                    <View style={styles.receiptPdfPreview}>
                      <Ionicons color="#B24343" name="document-text-outline" size={34} />
                      <Text style={styles.receiptPdfPreviewText}>PDF</Text>
                    </View>
                  ) : (
                    <Image source={{ uri: receiptAsset.uri }} style={styles.receiptPreviewImage} />
                  )}
                  <Text numberOfLines={1} style={styles.receiptPreviewName}>
                    {receiptAsset.fileName}
                  </Text>
                </View>
              ) : null}
              <View style={styles.receiptPickerActions}>
                <Pressable
                  onPress={() => handlePickReceipt("image")}
                  style={({ pressed }) => [
                    styles.receiptPickerButton,
                    pressed ? styles.receiptPickerButtonPressed : null,
                  ]}
                >
                  <Ionicons color={colors.primaryDark} name="image-outline" size={18} />
                  <Text style={styles.receiptPickerButtonText}>
                    {receiptAsset?.uri ? "CAMBIAR IMAGEN" : "IMAGEN"}
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => handlePickReceipt("pdf")}
                  style={({ pressed }) => [
                    styles.receiptPickerButton,
                    pressed ? styles.receiptPickerButtonPressed : null,
                  ]}
                >
                  <Ionicons color={colors.primaryDark} name="document-text-outline" size={18} />
                  <Text style={styles.receiptPickerButtonText}>
                    {receiptAsset?.uri ? "CAMBIAR PDF" : "PDF"}
                  </Text>
                </Pressable>
              </View>
            </>
          ) : (
            <View style={styles.registrationHintCard}>
              <Ionicons color={colors.primaryDark} name="checkmark-circle-outline" size={18} />
              <Text style={styles.registrationHintText}>
                Este torneo no exige comprobante para enviar la solicitud.
              </Text>
            </View>
          )}
          {isGuidedPlayerFlow ? (
            <View style={styles.stepNavRow}>
              <AppButton
                onPress={() => setActivePanel("availability")}
                style={styles.stepNavButton}
                title="ATRAS"
                variant="secondary"
              />
            </View>
          ) : null}
        </View>
      ) : null}

      {!showClosedNotice && isGuidedPlayerFlow && justSubmitted ? (
        <View style={styles.sentConfirmationCard}>
          <Ionicons color="#0F5F36" name="checkmark-circle" size={20} />
          <Text style={styles.sentConfirmationText}>
            Tu solicitud ya fue enviada. El organizador la va a revisar.
          </Text>
          <Pressable onPress={() => setJustSubmitted(false)}>
            <Text style={styles.sentConfirmationLink}>Hacer otro cambio</Text>
          </Pressable>
        </View>
      ) : !showClosedNotice && (isOrganizerPaymentEditor || activePanel === "payments") ? (
        <AppButton
          disabled={
            submitting ||
            (isOrganizerCreating && !pendingPairs.length) ||
            (!isOrganizerCreating &&
              !isOrganizerPaymentEditor &&
              requiresTransferReceipt &&
              !receiptAsset?.uri &&
              !hasExistingReceipt &&
              !canSubmitManualPairRequest)
          }
          onPress={() => handleSubmitRegistration()}
          title={submitButtonTitle}
        />
      ) : null}

      <AvailabilityEditor
        dayOptions={Array.isArray(tournamentDayOptions) && tournamentDayOptions.length ? tournamentDayOptions : null}
        initialAvailability={
          isOrganizerCreating && activePairForAvailability !== null
            ? (pairMeta[activePairForAvailability]?.availability || [])
            : availability
        }
        loading={false}
        onClose={() => {
          setAvailabilityEditorVisible(false);
          setActivePairForAvailability(null);
        }}
        onSave={async (nextAvailability) => {
          if (isOrganizerCreating && activePairForAvailability !== null) {
            setPairMeta((prev) => ({
              ...prev,
              [activePairForAvailability]: { ...(prev[activePairForAvailability] || {}), availability: nextAvailability },
            }));
            setActivePairForAvailability(null);
          } else if (registration) {
            const player1Payload = buildCurrentPlayerPayload(currentUser, currentPlayerRecord);
            const player2Payload = selectedPartner
              ? selectedPartner?.isGuest
                ? buildManualPlayerPayload(selectedPartner)
                : buildPartnerPayload(selectedPartner)
              : null;
            const paymentsOverride = isOrganizerPaymentEditor
              ? [player1Payload, player2Payload]
                  .filter((player) => player?.playerId)
                  .map((player) => ({
                    playerId: player.playerId,
                    userId: player.userId,
                    method: paymentMethodByPlayer[player.playerId] || "",
                  }))
              : [];
            await updateTournamentRegistration(tournament.id, registration.id, {
              allowGuestPlayers: isOrganizerEditing || isOrganizerCreating,
              availability: nextAvailability,
              paymentsOverride,
              player1: player1Payload,
              player2: player2Payload,
            });
            setAvailability(nextAvailability);
            await onRegistrationCreated?.();
          } else {
            setAvailability(nextAvailability);
          }
          setAvailabilityEditorVisible(false);
        }}
        saveSuccessMessage={
          isOrganizerCreating && activePairForAvailability !== null
            ? "Disponibilidad cargada para esta pareja."
            : "Tu disponibilidad para el torneo ya quedo actualizada."
        }
        subtitle={
          isOrganizerCreating && activePairForAvailability !== null
            ? "Agrega día y horas para jugar Zonas."
            : "Agrega dias y horarios disponibles para jugar zonas."
        }
        summaryEmptyText={
          isOrganizerCreating && activePairForAvailability !== null
            ? "Todavia no cargaste disponibilidad para esta pareja."
            : "Todavia no cargaste disponibilidad para este torneo."
        }
        title={
          isOrganizerCreating && activePairForAvailability !== null
            ? `Pareja ${activePairForAvailability + 1}`
            : "Disponibilidad para el torneo"
        }
        visible={availabilityEditorVisible}
      />

      <Modal
        animationType="fade"
        onRequestClose={() => (submitting ? null : setWithdrawalModalVisible(false))}
        transparent
        visible={withdrawalModalVisible}
      >
        <View style={styles.withdrawalModalOverlay}>
          <Pressable
            onPress={() => (submitting ? null : setWithdrawalModalVisible(false))}
            style={styles.withdrawalModalBackdrop}
          />
          <View style={styles.withdrawalModalCard}>
            <Text style={styles.withdrawalModalTitle}>Solicitar baja</Text>
            <Text style={styles.withdrawalModalText}>
              Vamos a avisarle al organizador para que confirme tu baja del torneo.
            </Text>

            <View style={styles.withdrawalModalActions}>
              <Pressable
                disabled={submitting}
                onPress={() => setWithdrawalModalVisible(false)}
                style={({ pressed }) => [
                  styles.withdrawalModalButton,
                  styles.withdrawalModalButtonSecondary,
                  pressed ? styles.withdrawalModalButtonPressed : null,
                ]}
              >
                <Text style={styles.withdrawalModalButtonSecondaryText}>Cancelar</Text>
              </Pressable>

              <Pressable
                disabled={submitting}
                onPress={handleRequestWithdrawal}
                style={({ pressed }) => [
                  styles.withdrawalModalButton,
                  styles.withdrawalModalButtonDanger,
                  pressed ? styles.withdrawalModalButtonPressed : null,
                ]}
              >
                <Text style={styles.withdrawalModalButtonDangerText}>
                  {submitting ? "Enviando..." : "Solicitar baja"}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      <Modal
        animationType="slide"
        onRequestClose={() => setPlayerPickerVisible(false)}
        transparent
        visible={playerPickerVisible}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          style={styles.modalOverlay}
        >
          <Pressable onPress={() => setPlayerPickerVisible(false)} style={styles.modalBackdrop} />
          <View style={[styles.modalCard, styles.playerPickerModalCard]}>
            {isOrganizerCreating ? (
              <View style={styles.pickerStepHeader}>
                <Text style={styles.modalTitle}>
                  PAREJA {pendingPairs.length + 1}
                </Text>
                <View style={styles.pickerStepDots}>
                  <View style={[styles.pickerDot, activePairSlot === "player1" ? styles.pickerDotActive : styles.pickerDotDone]} />
                  <View style={[styles.pickerDot, activePairSlot === "player2" ? styles.pickerDotActive : styles.pickerDotInactive]} />
                </View>
                <Text style={styles.pickerPairLabel}>
                  {activePairSlot === "player1" ? "Seleccioná el jugador 1" : "Seleccioná el jugador 2"}
                </Text>
              </View>
            ) : (
              <Text style={styles.modalTitle}>
                {activePairSlot === "player1" ? "Seleccionar Jugador 1" : "Seleccionar Jugador 2"}
              </Text>
            )}

            {isOrganizerCreating && activePairSlot === "player2" && selectedPlayer1 ? (
              <View style={styles.pickerPlayer1Confirmed}>
                <Ionicons color="#1D7A34" name="checkmark-circle" size={16} />
                <Text style={styles.pickerPlayer1ConfirmedText} numberOfLines={1}>
                  {getPlayerDisplayName(selectedPlayer1)}
                </Text>
                <Text style={styles.pickerPlayer1ConfirmedLabel}>J1 ✓</Text>
              </View>
            ) : null}

            {isOrganizerCreating && pendingPairs.length > 0 ? (
              <ScrollView
                ref={confirmedListRef}
                nestedScrollEnabled
                showsVerticalScrollIndicator={false}
                style={styles.pickerConfirmedList}
                contentContainerStyle={styles.pickerConfirmedListContent}
              >
                {pendingPairs.map((pair, index) => (
                  <View key={index} style={styles.pickerConfirmedItem}>
                    <Ionicons color="#1D7A34" name="checkmark-circle" size={13} />
                    <Text style={styles.pickerConfirmedItemText} numberOfLines={1}>
                      <Text style={styles.pickerConfirmedItemLabel}>P{index + 1} </Text>
                      {getPlayerDisplayName(pair.player1)} · {getPlayerDisplayName(pair.player2)}
                    </Text>
                  </View>
                ))}
              </ScrollView>
            ) : null}

            <View style={[styles.pickerSearchRow, (playerCategoryFilter || playerSexFilter || playerCityFilter) && styles.pickerSearchRowActive]}>
              <TextInput
                onChangeText={setPlayerPickerQuery}
                placeholder="Buscar jugador"
                placeholderTextColor={colors.muted}
                style={styles.pickerSearchInput}
                value={playerPickerQuery}
              />
              <Pressable
                onPress={() => setPlayerFilterVisible((v) => !v)}
                style={styles.pickerFilterButton}
              >
                <Ionicons
                  color={playerCategoryFilter || playerSexFilter || playerCityFilter ? "#1A7F5A" : colors.muted}
                  name="options-outline"
                  size={15}
                />
                {(playerCategoryFilter || playerSexFilter || playerCityFilter) ? (
                  <View style={styles.pickerFilterDot} />
                ) : null}
              </Pressable>
            </View>

            {playerCategoryFilter || playerSexFilter || playerCityFilter ? (
              <View style={styles.pickerActiveFiltersRow}>
                {playerCategoryFilter ? (
                  <Pressable
                    onPress={() => setPlayerCategoryFilter("")}
                    style={styles.pickerActiveFilterChip}
                  >
                    <Text style={styles.pickerActiveFilterChipText}>
                      Categoría: {playerCategoryFilter}
                    </Text>
                    <Ionicons color="#1A7F5A" name="close" size={12} />
                  </Pressable>
                ) : null}
                {playerSexFilter ? (
                  <Pressable
                    onPress={() => setPlayerSexFilter("")}
                    style={styles.pickerActiveFilterChip}
                  >
                    <Text style={styles.pickerActiveFilterChipText}>Sexo: {playerSexFilter}</Text>
                    <Ionicons color="#1A7F5A" name="close" size={12} />
                  </Pressable>
                ) : null}
                {playerCityFilter ? (
                  <Pressable
                    onPress={() => setPlayerCityFilter("")}
                    style={styles.pickerActiveFilterChip}
                  >
                    <Text style={styles.pickerActiveFilterChipText}>
                      Ciudad: {playerCityFilter}
                    </Text>
                    <Ionicons color="#1A7F5A" name="close" size={12} />
                  </Pressable>
                ) : null}
              </View>
            ) : null}

            {playerFilterVisible ? (
              <View style={styles.pickerFilterPanel}>
                {playerCategoryOptions.length > 0 ? (
                  <View style={styles.pickerFilterGroup}>
                    <Text style={styles.pickerFilterGroupLabel}>Categoría</Text>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.pickerFilterChips}>
                      {playerCategoryOptions.map((cat) => (
                        <Pressable
                          key={cat}
                          onPress={() => setPlayerCategoryFilter((v) => v === cat ? "" : cat)}
                          style={[styles.pickerFilterChip, playerCategoryFilter === cat && styles.pickerFilterChipActive]}
                        >
                          <Text style={[styles.pickerFilterChipText, playerCategoryFilter === cat && styles.pickerFilterChipTextActive]}>
                            {cat}
                          </Text>
                        </Pressable>
                      ))}
                    </ScrollView>
                  </View>
                ) : null}

                <View style={styles.pickerFilterGroup}>
                  <Text style={styles.pickerFilterGroupLabel}>Sexo</Text>
                  <View style={styles.pickerFilterChips}>
                    {["Masculino", "Femenino"].map((sex) => (
                      <Pressable
                        key={sex}
                        onPress={() => setPlayerSexFilter((v) => v === sex ? "" : sex)}
                        style={[styles.pickerFilterChip, playerSexFilter === sex && styles.pickerFilterChipActive]}
                      >
                        <Text style={[styles.pickerFilterChipText, playerSexFilter === sex && styles.pickerFilterChipTextActive]}>
                          {sex}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                </View>

                <View style={styles.pickerFilterGroup}>
                  <Text style={styles.pickerFilterGroupLabel}>Ciudad</Text>
                  <TextInput
                    onChangeText={setPlayerCityFilter}
                    placeholder="Escribí una ciudad..."
                    placeholderTextColor={colors.muted}
                    style={styles.pickerFilterCityInput}
                    value={playerCityFilter}
                  />
                </View>

                <Pressable
                  onPress={() => setPlayerFilterVisible(false)}
                  style={styles.pickerFilterDoneButton}
                >
                  <Text style={styles.pickerFilterDoneButtonText}>Listo</Text>
                </Pressable>
              </View>
            ) : null}

            <Pressable
              onPress={() => {
                setPlayerPickerVisible(false);
                setGuestTarget(activePairSlot);
                setGuestModalVisible(true);
              }}
              style={styles.createGuestInlineButton}
            >
              <Text style={styles.createGuestInlineButtonText}>
                {isOrganizerCreating
                  ? activePairSlot === "player1"
                    ? "Crear jugador no registrado"
                    : "Crear jugador no registrado"
                  : "Crear no registrado"}
              </Text>
            </Pressable>

            <ScrollView
              contentContainerStyle={styles.playerPickerList}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              {playerPickerResults.map((player) => (
                <Pressable
                  key={player.id}
                  onPress={() => handleSelectPlayerForSlot(activePairSlot, player)}
                  style={styles.playerPickerItem}
                >
                  {hasProfileImage(player?.foto) ? (
                    <Image source={{ uri: player.foto }} style={styles.playerPickerAvatar} />
                  ) : (
                    <View style={styles.playerPickerAvatarPlaceholder}>
                      <Ionicons color="#9CA3AF" name="person" size={18} />
                    </View>
                  )}
                  <View style={styles.playerPickerCopy}>
                    <Text style={styles.playerPickerName}>{getPlayerDisplayName(player)}</Text>
                    <Text style={styles.playerPickerMeta}>
                      {[player.categoria, player.ciudad].filter(Boolean).join(" - ") || "Jugador registrado"}
                    </Text>
                  </View>
                  <Ionicons color={colors.primaryDark} name="chevron-forward" size={18} />
                </Pressable>
              ))}

              {!playerPickerResults.length ? (
                <View style={styles.playerPickerEmpty}>
                  <Text style={styles.playerPickerEmptyText}>No encontramos jugadores con ese filtro.</Text>
                </View>
              ) : null}
            </ScrollView>

            <View style={styles.modalActions}>
              <Pressable onPress={() => setPlayerPickerVisible(false)} style={styles.secondaryButton}>
                <Text style={styles.secondaryButtonText}>
                  {isOrganizerCreating && pendingPairs.length > 0 ? "Finalizar" : "Cancelar"}
                </Text>
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      <Modal
        animationType="slide"
        onRequestClose={() => setGuestModalVisible(false)}
        transparent
        visible={guestModalVisible}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          style={styles.modalOverlay}
        >
          <Pressable onPress={() => setGuestModalVisible(false)} style={styles.modalBackdrop} />
          <View style={[styles.modalCard, styles.guestModalCard]}>
            <ScrollView
              contentContainerStyle={styles.guestModalScrollContent}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              <Text style={styles.modalTitle}>Agregar jugador manual</Text>
              <Text style={styles.modalText}>
                Este jugador quedara cargado solo dentro de esta inscripcion del torneo.
              </Text>
              <TextInput
                onChangeText={setGuestName}
                placeholder="Nombre"
                placeholderTextColor={colors.muted}
                style={styles.modalInput}
                value={guestName}
              />
              <TextInput
                onChangeText={setGuestLastName}
                placeholder="Apellido"
                placeholderTextColor={colors.muted}
                style={styles.modalInput}
                value={guestLastName}
              />
              <SelectField
                label="Categoria"
                onClose={() => setGuestCategoryPickerVisible(false)}
                onOpen={() => setGuestCategoryPickerVisible(true)}
                onlyTrigger
                onSelect={setGuestCategory}
                options={LEAGUE_CATEGORY_OPTIONS}
                placeholder="Seleccionar categoria"
                value={guestCategory}
                visible={guestCategoryPickerVisible}
              />
              <View style={styles.guestSexRow}>
                {["Masculino", "Femenino"].map((sexOption) => (
                  <Pressable
                    key={sexOption}
                    onPress={() => setGuestSex(sexOption)}
                    style={[
                      styles.guestSexChip,
                      guestSex === sexOption ? styles.guestSexChipActive : null,
                    ]}
                  >
                    <Text
                      style={[
                        styles.guestSexChipText,
                        guestSex === sexOption ? styles.guestSexChipTextActive : null,
                      ]}
                    >
                      {sexOption}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </ScrollView>
            <View style={[styles.modalActions, styles.guestModalActions]}>
              <Pressable onPress={() => setGuestModalVisible(false)} style={styles.secondaryButton}>
                <Text style={styles.secondaryButtonText}>Cancelar</Text>
              </Pressable>
              <Pressable onPress={handleCreateGuestPlayer} style={styles.primaryButton}>
                <Text style={styles.primaryButtonText}>Agregar</Text>
              </Pressable>
            </View>
            {/* Superposicion del combo de categoria, fuera del ScrollView:
            dentro quedaba atrapada en el contenido scrolleable en vez de
            cubrir toda la pantalla visible. */}
            <SelectField
              label="Categoria"
              onClose={() => setGuestCategoryPickerVisible(false)}
              onlyOverlay
              onSelect={setGuestCategory}
              options={LEAGUE_CATEGORY_OPTIONS}
              value={guestCategory}
              visible={guestCategoryPickerVisible}
            />
          </View>
        </KeyboardAvoidingView>
      </Modal>

      <Modal
        animationType="fade"
        onRequestClose={() => setMaxPairsConfirm(null)}
        transparent
        visible={Boolean(maxPairsConfirm)}
      >
        <View style={styles.maxPairsOverlay}>
          <Pressable onPress={() => setMaxPairsConfirm(null)} style={styles.maxPairsBackdrop} />
          <View style={styles.maxPairsCard}>
            <View style={styles.maxPairsIcon}>
              <Text style={styles.maxPairsIconText}>!</Text>
            </View>
            <Text style={styles.maxPairsTitle}>Límite de parejas alcanzado</Text>
            <Text style={styles.maxPairsMessage}>
              {`El torneo tiene un límite de `}
              <Text style={styles.maxPairsBold}>{maxPairsConfirm?.maxPairs} parejas</Text>
              {`. Hay ${maxPairsConfirm?.activeCount} inscriptas y estás agregando ${maxPairsConfirm?.adding}${maxPairsConfirm?.exceso > 0 ? `, superando el límite en ${maxPairsConfirm.exceso}` : ""}.\n\n¿Querés agregarlas igual?`}
            </Text>
            <View style={styles.maxPairsActions}>
              <Pressable
                onPress={() => setMaxPairsConfirm(null)}
                style={({ pressed }) => [styles.maxPairsBtnSecondary, pressed && styles.maxPairsBtnPressed]}
              >
                <Text style={styles.maxPairsBtnSecondaryText}>Cancelar</Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  setMaxPairsConfirm(null);
                  handleSubmitRegistration({ bypassMaxPairs: true });
                }}
                style={({ pressed }) => [styles.maxPairsBtnPrimary, pressed && styles.maxPairsBtnPressed]}
              >
                <Text style={styles.maxPairsBtnPrimaryText}>Agregar igual</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  tabBody: {
    gap: spacing.md,
  },
  blockCard: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderRadius: 18,
    borderWidth: 1,
    padding: spacing.md,
  },
  blockText: {
    color: colors.text,
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
    lineHeight: 19,
    marginTop: spacing.xs,
  },
  blockTextCentered: {
    color: colors.muted,
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
    lineHeight: 19,
    marginTop: spacing.xs,
    textAlign: "center",
  },
  receiptSectionTitle: {
    color: colors.primaryDark,
    fontSize: 13,
    fontFamily: "Inter_900Black",
    letterSpacing: 0.3,
    marginTop: spacing.md,
    textAlign: "center",
    textTransform: "uppercase",
  },
  blockTitleCentered: {
    color: colors.primaryDark,
    fontSize: 14,
    fontFamily: "Inter_800ExtraBold",
    textAlign: "center",
    textTransform: "uppercase",
  },
  partnerSearchTitleRow: {
    alignItems: "center",
    flexDirection: "row",
    gap: 6,
    justifyContent: "center",
  },
  editingPairBadge: {
    alignItems: "center",
    alignSelf: "center",
    backgroundColor: "#EEF4FF",
    borderColor: "#C7D7F5",
    borderRadius: 999,
    borderWidth: 1,
    flexDirection: "row",
    gap: 6,
    marginTop: spacing.xs,
    maxWidth: "100%",
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
  },
  editingPairBadgeText: {
    color: colors.primaryDark,
    fontSize: 12,
    fontFamily: "Inter_800ExtraBold",
  },
  paymentStatusText: {
    color: colors.primaryDark,
    fontSize: 12,
    fontFamily: "Inter_800ExtraBold",
    marginTop: spacing.sm,
    textAlign: "center",
  },
  organizerPairSection: {
    marginBottom: spacing.sm,
  },
  addPairButton: {
    alignItems: "center",
    backgroundColor: "#F3FBF7",
    borderColor: "#BFE5CD",
    borderRadius: 14,
    borderStyle: "dashed",
    borderWidth: 1.5,
    flexDirection: "row",
    gap: 8,
    justifyContent: "center",
    paddingVertical: 18,
  },
  addPairButtonText: {
    color: "#1A7F5A",
    fontSize: 13,
    fontFamily: "Inter_800ExtraBold",
    letterSpacing: 0.5,
  },
  partnerNotInAppButton: {
    alignItems: "center",
    backgroundColor: "#F3FAF6",
    borderColor: "#D5EADF",
    borderRadius: 14,
    borderStyle: "dashed",
    borderWidth: 1.5,
    marginTop: spacing.sm,
    paddingVertical: 12,
  },
  partnerNotInAppButtonText: {
    color: colors.primaryDark,
    fontSize: 13,
    fontFamily: "Inter_700Bold",
  },
  pickerPairLabel: {
    color: "#5A9E80",
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },
  pickerStepHeader: {
    alignItems: "center",
    gap: 5,
    marginBottom: 4,
  },
  pickerConfirmedList: {
    marginBottom: 8,
    maxHeight: 78,
  },
  pickerConfirmedListContent: {
    gap: 3,
  },
  pickerConfirmedItem: {
    alignItems: "center",
    flexDirection: "row",
    gap: 5,
  },
  pickerConfirmedItemText: {
    color: "#4B7A64",
    flex: 1,
    fontSize: 12,
  },
  pickerConfirmedItemLabel: {
    fontFamily: "Inter_700Bold",
  },
  confirmedPairCard: {
    backgroundColor: "#EEF7F3",
    borderColor: "#BFE5CD",
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  confirmedPairHeader: {
    alignItems: "center",
    flexDirection: "row",
    gap: 6,
    marginBottom: 4,
  },
  confirmedPairLabel: {
    color: "#1D7A34",
    flex: 1,
    fontSize: 11,
    fontFamily: "Inter_800ExtraBold",
    textTransform: "uppercase",
  },
  confirmedPairDelete: {
    padding: 2,
  },
  confirmedPairNames: {
    color: "#144234",
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
    marginLeft: 21,
  },
  confirmedPairSlotLabel: {
    color: "#1D7A34",
    fontFamily: "Inter_800ExtraBold",
  },
  pairMetaRow: {
    borderTopColor: "#E5EFE9",
    borderTopWidth: 1,
    flexDirection: "row",
    gap: 6,
    marginTop: 8,
    paddingTop: 8,
  },
  pairMetaButton: {
    alignItems: "center",
    borderColor: colors.border,
    borderRadius: 99,
    borderWidth: 1,
    flexDirection: "row",
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  pairMetaButtonActive: {
    backgroundColor: "#EEF7F3",
    borderColor: "#BFE5CD",
  },
  pairMetaButtonText: {
    color: colors.muted,
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
  },
  pairMetaButtonTextActive: {
    color: "#1A7F5A",
  },
  pairMetaPaymentRow: {
    flexDirection: "row",
    gap: 6,
    marginTop: 6,
  },
  pairMetaPaymentChip: {
    borderColor: colors.border,
    borderRadius: 99,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  pairMetaPaymentChipActive: {
    backgroundColor: "#1A7F5A",
    borderColor: "#1A7F5A",
  },
  pairMetaPaymentChipText: {
    color: colors.text,
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },
  pairMetaPaymentChipTextActive: {
    color: "#FFFFFF",
  },
  pickerStepDots: {
    flexDirection: "row",
    gap: 6,
  },
  pickerDot: {
    borderRadius: 99,
    height: 6,
    width: 6,
  },
  pickerDotActive: {
    backgroundColor: "#1A7F5A",
    width: 18,
  },
  pickerDotDone: {
    backgroundColor: "#1A7F5A",
  },
  pickerDotInactive: {
    backgroundColor: "#D1D5DB",
  },
  pickerPlayer1Confirmed: {
    alignItems: "center",
    backgroundColor: "#EEF7F3",
    borderColor: "#BFE5CD",
    borderRadius: 10,
    borderWidth: 1,
    flexDirection: "row",
    gap: 6,
    marginBottom: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  pickerPlayer1ConfirmedText: {
    color: "#144234",
    flex: 1,
    fontSize: 13,
    fontFamily: "Inter_700Bold",
  },
  pickerPlayer1ConfirmedLabel: {
    color: "#1D7A34",
    fontSize: 11,
    fontFamily: "Inter_800ExtraBold",
  },
  pairSlotsColumn: {
    gap: spacing.sm,
  },
  pairSlotHeader: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "space-between",
    minHeight: 20,
  },
  organizerPlayerCard: {
    backgroundColor: "#F5FAF7",
    borderColor: colors.border,
    borderRadius: 14,
    borderWidth: 1,
    padding: spacing.sm,
  },
  organizerPlayerLabel: {
    color: colors.primaryDark,
    fontSize: 12,
    fontFamily: "Inter_800ExtraBold",
    textTransform: "uppercase",
  },
  organizerPlayerStatusIconWrap: {
    alignItems: "center",
    justifyContent: "center",
    minHeight: 20,
  },
  organizerPlayerName: {
    color: colors.text,
    fontSize: 14,
    fontFamily: "Inter_800ExtraBold",
    lineHeight: 18,
    marginTop: spacing.sm,
  },
  organizerPlayerMeta: {
    color: colors.muted,
    fontSize: 11,
    fontFamily: "Inter_700Bold",
    marginTop: 6,
  },
  organizerPlayerActions: {
    flexDirection: "row",
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  categoryWarningCard: {
    alignItems: "center",
    backgroundColor: "#FFF7E8",
    borderColor: "#F3D7A0",
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: "row",
    marginTop: spacing.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.sm,
  },
  categoryWarningText: {
    color: "#8A5A00",
    flex: 1,
    fontSize: 12,
    fontFamily: "Inter_700Bold",
    lineHeight: 17,
    marginLeft: spacing.sm,
  },
  organizerAddButton: {
    alignItems: "center",
    backgroundColor: "#EDF7F2",
    borderColor: "#C9E5D8",
    borderRadius: 999,
    borderWidth: 1,
    justifyContent: "center",
    minHeight: 36,
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
  },
  organizerAddButtonText: {
    color: colors.primaryDark,
    fontSize: 12,
    fontFamily: "Inter_800ExtraBold",
  },
  deletePlayerIconButton: {
    alignItems: "center",
    justifyContent: "center",
    minHeight: 34,
    minWidth: 34,
  },
  clearPlayerButton: {
    alignItems: "center",
    backgroundColor: "#FFF1F1",
    borderColor: "#F1C8C8",
    borderRadius: 999,
    borderWidth: 1,
    justifyContent: "center",
    minHeight: 36,
    paddingHorizontal: spacing.md,
  },
  clearPlayerButtonText: {
    color: "#B24343",
    fontSize: 12,
    fontFamily: "Inter_800ExtraBold",
  },
  paymentTargetChip: {
    backgroundColor: "#F3F6F8",
    borderColor: colors.border,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
  },
  paymentTargetChipActive: {
    backgroundColor: colors.primaryDark,
    borderColor: colors.primaryDark,
  },
  paymentTargetChipText: {
    color: colors.primaryDark,
    fontSize: 11,
    fontFamily: "Inter_800ExtraBold",
  },
  paymentTargetChipTextActive: {
    color: colors.surface,
  },
  paymentTargetsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.xs,
    justifyContent: "center",
    marginTop: spacing.sm,
  },
  organizerPaymentCards: {
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  organizerPaymentSimpleCard: {
    backgroundColor: "#F8FAFC",
    borderColor: colors.border,
    borderRadius: 14,
    borderWidth: 1,
    padding: spacing.sm,
  },
  organizerPaymentCardHeader: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "space-between",
  },
  organizerPaymentCardTitleRow: {
    alignItems: "center",
    flex: 1,
    flexDirection: "row",
    gap: spacing.xs,
  },
  organizerPaymentSimpleTitle: {
    color: colors.primaryDark,
    flex: 1,
    fontSize: 13,
    fontFamily: "Inter_800ExtraBold",
    paddingRight: spacing.sm,
  },
  organizerPaymentInlineMethods: {
    flexDirection: "row",
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  organizerInlineMethodButton: {
    alignItems: "center",
    backgroundColor: "#F3F6F8",
    borderColor: colors.border,
    borderRadius: 999,
    borderWidth: 1,
    justifyContent: "center",
    minHeight: 34,
    paddingHorizontal: spacing.md,
  },
  organizerInlineMethodButtonActive: {
    backgroundColor: colors.primaryDark,
    borderColor: colors.primaryDark,
  },
  organizerInlineMethodButtonText: {
    color: colors.primaryDark,
    fontSize: 12,
    fontFamily: "Inter_800ExtraBold",
  },
  organizerInlineMethodButtonTextActive: {
    color: colors.surface,
  },
  organizerReceiptButton: {
    alignItems: "center",
    alignSelf: "flex-start",
    backgroundColor: "#EDF4FF",
    borderColor: "#BFD3F3",
    borderRadius: 999,
    borderWidth: 1,
    justifyContent: "center",
    marginTop: spacing.sm,
    minHeight: 34,
    paddingHorizontal: spacing.md,
  },
  organizerReceiptButtonText: {
    color: "#214A84",
    fontSize: 11,
    fontFamily: "Inter_800ExtraBold",
  },
  receiptPreviewCard: {
    alignItems: "center",
    backgroundColor: "#F5FAF7",
    borderColor: colors.border,
    borderRadius: 8,
    borderWidth: 1,
    marginTop: spacing.sm,
    padding: spacing.sm,
  },
  receiptPickerActions: {
    flexDirection: "row",
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  receiptPickerButton: {
    alignItems: "center",
    backgroundColor: colors.secondary,
    borderColor: colors.border,
    borderRadius: 16,
    borderWidth: 1,
    flex: 1,
    flexDirection: "row",
    gap: spacing.xs,
    justifyContent: "center",
    minHeight: 46,
    paddingHorizontal: spacing.sm,
  },
  receiptPickerButtonPressed: {
    opacity: 0.9,
    transform: [{ scale: 0.98 }],
  },
  receiptPickerButtonText: {
    color: colors.primary,
    fontSize: 13,
    fontFamily: "Inter_800ExtraBold",
  },
  mercadoPagoInfoButton: {
    alignItems: "center",
    backgroundColor: "#F3FBF7",
    borderColor: "#BFE5CD",
    borderRadius: 16,
    borderWidth: 1,
    flexDirection: "row",
    gap: spacing.xs,
    justifyContent: "center",
    marginTop: spacing.sm,
    minHeight: 44,
    paddingHorizontal: spacing.sm,
  },
  mercadoPagoInfoButtonText: {
    color: "#1A7F5A",
    fontSize: 13,
    fontFamily: "Inter_800ExtraBold",
  },
  modalOverlay: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: "flex-end",
  },
  modalBackdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(15,23,42,0.35)",
  },
  modalCard: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: "88%",
    padding: spacing.lg,
    paddingTop: spacing.xl + spacing.xs,
  },
  guestModalCard: {
    maxHeight: "84%",
    paddingBottom: spacing.xl + 26,
  },
  playerPickerModalCard: {
    maxHeight: "84%",
    paddingBottom: spacing.xl + 26,
  },
  guestModalScrollContent: {
    paddingBottom: spacing.sm,
  },
  modalTitle: {
    color: colors.text,
    fontSize: 18,
    fontFamily: "Inter_800ExtraBold",
    lineHeight: 24,
    textAlign: "center",
  },
  modalText: {
    color: colors.muted,
    fontSize: 13,
    lineHeight: 19,
    marginTop: spacing.sm,
    textAlign: "center",
  },
  playerCategorySelectWrap: {
    marginTop: spacing.sm,
  },
  playerCategorySelectLabel: {
    textAlign: "center",
  },
  playerCategorySelectField: {
    minHeight: 46,
  },
  createGuestInlineButton: {
    alignItems: "center",
    alignSelf: "center",
    backgroundColor: "#EBF4FF",
    borderColor: "#93C5FD",
    borderRadius: 999,
    borderWidth: 1,
    justifyContent: "center",
    marginTop: spacing.sm,
    minHeight: 38,
    paddingHorizontal: spacing.lg,
  },
  createGuestInlineButtonText: {
    color: "#1D4ED8",
    fontSize: 12,
    fontFamily: "Inter_800ExtraBold",
    textTransform: "uppercase",
  },
  playerPickerList: {
    gap: spacing.sm,
    marginTop: spacing.md,
    paddingBottom: spacing.sm,
  },
  playerPickerItem: {
    alignItems: "center",
    backgroundColor: "#F8FAFC",
    borderColor: colors.border,
    borderRadius: 14,
    borderWidth: 1,
    flexDirection: "row",
    justifyContent: "space-between",
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  playerPickerAvatar: {
    borderRadius: 20,
    height: 40,
    marginRight: spacing.sm,
    width: 40,
  },
  playerPickerAvatarPlaceholder: {
    alignItems: "center",
    backgroundColor: "#E5E7EB",
    borderRadius: 20,
    height: 40,
    justifyContent: "center",
    marginRight: spacing.sm,
    width: 40,
  },
  playerPickerCopy: {
    flex: 1,
    paddingRight: spacing.sm,
  },
  playerPickerName: {
    color: colors.text,
    fontSize: 14,
    fontFamily: "Inter_800ExtraBold",
  },
  playerPickerMeta: {
    color: colors.muted,
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
    marginTop: 2,
  },
  playerPickerEmpty: {
    backgroundColor: "#F8FAFC",
    borderColor: colors.border,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
  },
  playerPickerEmptyText: {
    color: colors.muted,
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
    textAlign: "center",
  },
  modalInput: {
    backgroundColor: "#F8FAFC",
    borderColor: colors.border,
    borderRadius: 14,
    borderWidth: 1,
    color: colors.text,
    fontSize: 14,
    marginTop: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  pickerSearchRow: {
    alignItems: "center",
    backgroundColor: "#F8FAFC",
    borderColor: colors.border,
    borderRadius: 14,
    borderWidth: 1,
    flexDirection: "row",
    marginTop: spacing.sm,
    paddingRight: 6,
  },
  pickerSearchRowActive: {
    borderColor: "#BFE5CD",
  },
  pickerSearchInput: {
    color: colors.text,
    flex: 1,
    fontSize: 14,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  pickerFilterButton: {
    alignItems: "center",
    justifyContent: "center",
    padding: 4,
  },
  pickerFilterDot: {
    backgroundColor: "#1A7F5A",
    borderRadius: 99,
    height: 5,
    position: "absolute",
    right: 2,
    top: 2,
    width: 5,
  },
  pickerFilterPanel: {
    backgroundColor: "#F8FAFC",
    borderColor: colors.border,
    borderRadius: 14,
    borderWidth: 1,
    gap: 10,
    marginTop: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  pickerFilterGroup: {
    gap: 6,
  },
  pickerFilterGroupLabel: {
    color: colors.muted,
    fontSize: 11,
    fontFamily: "Inter_700Bold",
    letterSpacing: 0.5,
    textTransform: "uppercase",
  },
  pickerFilterChips: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  pickerFilterChip: {
    backgroundColor: "#FFFFFF",
    borderColor: colors.border,
    borderRadius: 99,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  pickerFilterChipActive: {
    backgroundColor: "#1A7F5A",
    borderColor: "#1A7F5A",
  },
  pickerFilterChipText: {
    color: colors.text,
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },
  pickerFilterChipTextActive: {
    color: "#FFFFFF",
  },
  pickerFilterCityInput: {
    backgroundColor: "#FFFFFF",
    borderColor: colors.border,
    borderRadius: 10,
    borderWidth: 1,
    color: colors.text,
    fontSize: 13,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  pickerFilterDoneButton: {
    alignItems: "center",
    backgroundColor: "#1A7F5A",
    borderRadius: 10,
    paddingVertical: 9,
  },
  pickerFilterDoneButtonText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontFamily: "Inter_700Bold",
    letterSpacing: 0.3,
  },
  pickerActiveFiltersRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    marginTop: 8,
  },
  pickerActiveFilterChip: {
    alignItems: "center",
    backgroundColor: "#EAF7EF",
    borderColor: "#BFE5CD",
    borderRadius: 99,
    borderWidth: 1,
    flexDirection: "row",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  pickerActiveFilterChipText: {
    color: "#1A7F5A",
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },
  guestSexRow: {
    flexDirection: "row",
    gap: spacing.sm,
    justifyContent: "center",
    marginTop: spacing.sm,
  },
  guestSexChip: {
    backgroundColor: "#F3F6F8",
    borderColor: colors.border,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
  },
  guestSexChipActive: {
    backgroundColor: colors.primaryDark,
    borderColor: colors.primaryDark,
  },
  guestSexChipText: {
    color: colors.primaryDark,
    fontSize: 12,
    fontFamily: "Inter_800ExtraBold",
  },
  guestSexChipTextActive: {
    color: colors.surface,
  },
  modalActions: {
    flexDirection: "row",
    gap: spacing.sm,
    justifyContent: "space-between",
    marginTop: spacing.lg,
  },
  guestModalActions: {
    marginTop: spacing.md,
  },
  secondaryButton: {
    alignItems: "center",
    borderColor: colors.border,
    borderRadius: 14,
    borderWidth: 1,
    flex: 1,
    justifyContent: "center",
    minHeight: 46,
  },
  secondaryButtonText: {
    color: colors.primaryDark,
    fontSize: 14,
    fontFamily: "Inter_800ExtraBold",
  },
  primaryButton: {
    alignItems: "center",
    backgroundColor: colors.primaryDark,
    borderColor: colors.primaryDark,
    borderRadius: 14,
    borderWidth: 1,
    flex: 1,
    justifyContent: "center",
    minHeight: 46,
  },
  primaryButtonText: {
    color: colors.surface,
    fontSize: 14,
    fontFamily: "Inter_800ExtraBold",
  },
  receiptPreviewImage: {
    borderRadius: 8,
    height: 150,
    resizeMode: "cover",
    width: "100%",
  },
  receiptPdfPreview: {
    alignItems: "center",
    backgroundColor: "#FFF3F3",
    borderColor: "#E8C5C5",
    borderRadius: 8,
    borderWidth: 1,
    gap: spacing.xs,
    justifyContent: "center",
    minHeight: 110,
    width: "100%",
  },
  receiptPdfPreviewText: {
    color: "#B24343",
    fontSize: 12,
    fontFamily: "Inter_900Black",
  },
  receiptPreviewName: {
    color: colors.text,
    fontSize: 12,
    fontFamily: "Inter_700Bold",
    marginTop: spacing.sm,
  },
  stepProgressWrap: {
    backgroundColor: "#F0F7F4",
    borderRadius: 16,
    marginTop: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  stepProgressLabel: {
    color: colors.primaryDark,
    fontSize: 15,
    fontFamily: "Inter_900Black",
    letterSpacing: 0.4,
    marginBottom: spacing.xs,
    textAlign: "center",
    textTransform: "uppercase",
  },
  stepSegmentsRow: {
    flexDirection: "row",
    gap: spacing.xs,
  },
  stepSegmentItem: {
    flex: 1,
  },
  stepSegmentBar: {
    backgroundColor: colors.border,
    borderRadius: 999,
    height: 6,
    marginBottom: 4,
  },
  stepSegmentBarActive: {
    backgroundColor: colors.primaryLight,
  },
  stepSegmentLabel: {
    color: colors.muted,
    fontSize: 11,
    fontFamily: "Inter_700Bold",
    textAlign: "center",
  },
  stepSegmentLabelActive: {
    color: colors.primaryDark,
    fontFamily: "Inter_900Black",
  },
  stepIconBadge: {
    alignItems: "center",
    alignSelf: "center",
    backgroundColor: "#EAFBF3",
    borderRadius: 999,
    height: 48,
    justifyContent: "center",
    marginBottom: spacing.xs,
    width: 48,
  },
  stepNavRow: {
    flexDirection: "row",
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  stepNavButton: {
    flex: 1,
    marginBottom: 0,
  },
  paymentHintCard: {
    alignItems: "flex-start",
    backgroundColor: "#F0F7F4",
    borderColor: colors.border,
    borderRadius: 14,
    borderWidth: 1,
    flexDirection: "row",
    gap: spacing.sm,
    marginBottom: spacing.sm,
    padding: spacing.md,
  },
  paymentHintText: {
    color: colors.text,
    flex: 1,
    fontSize: 13,
    fontFamily: "Inter_700Bold",
    lineHeight: 18,
  },
  unsavedPaymentBanner: {
    alignItems: "flex-start",
    backgroundColor: "#FFF4E3",
    borderColor: "#F2C94C",
    borderRadius: 14,
    borderWidth: 1,
    flexDirection: "row",
    gap: spacing.sm,
    marginBottom: spacing.sm,
    padding: spacing.md,
  },
  unsavedPaymentBannerText: {
    color: "#8A5A10",
    flex: 1,
    fontSize: 12,
    fontFamily: "Inter_700Bold",
    lineHeight: 17,
  },
  sentConfirmationCard: {
    alignItems: "center",
    backgroundColor: "#EEF9F1",
    borderColor: "#B7DFBF",
    borderRadius: 16,
    borderWidth: 1,
    gap: 6,
    padding: spacing.lg,
  },
  sentConfirmationText: {
    color: "#0F5F36",
    fontSize: 14,
    fontFamily: "Inter_800ExtraBold",
    textAlign: "center",
  },
  sentConfirmationLink: {
    color: colors.primaryDark,
    fontSize: 13,
    fontFamily: "Inter_800ExtraBold",
    marginTop: spacing.xs,
    textDecorationLine: "underline",
  },
  registrationHintCard: {
    alignItems: "center",
    backgroundColor: "#EFF8F4",
    borderColor: colors.border,
    borderRadius: 8,
    borderWidth: 1,
    flexDirection: "row",
    marginTop: spacing.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.sm,
  },
  registrationHintText: {
    color: colors.text,
    flex: 1,
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
    lineHeight: 19,
    marginLeft: spacing.sm,
  },
  registrationStatusCard: {
    alignItems: "center",
    backgroundColor: "#EFF8F4",
    borderColor: colors.border,
    borderRadius: 12,
    borderWidth: 1,
    marginTop: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  closedNoticeCard: {
    alignItems: "center",
    backgroundColor: "#FFF7E3",
    borderColor: "#E8D59A",
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: "row",
    gap: spacing.sm,
    justifyContent: "center",
    marginTop: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
  },
  closedNoticeText: {
    color: "#9B6A00",
    fontSize: 14,
    fontFamily: "Inter_800ExtraBold",
  },
  registrationStatusLabel: {
    color: colors.muted,
    fontSize: 11,
    fontFamily: "Inter_800ExtraBold",
    textTransform: "uppercase",
  },
  registrationStatusValue: {
    color: colors.primaryDark,
    fontSize: 16,
    fontFamily: "Inter_900Black",
    marginTop: 2,
    textTransform: "uppercase",
  },
  registrationStatusValueConfirmed: {
    color: "#0F5F36",
  },
  registrationStatusValueReview: {
    color: "#2D5B8C",
  },
  registrationStatusValueMuted: {
    color: "#576773",
  },
  withdrawalActionWrap: {
    alignItems: "center",
    marginTop: spacing.sm,
  },
  withdrawalButton: {
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
  },
  withdrawalButtonPressed: {
    opacity: 0.7,
  },
  withdrawalButtonText: {
    color: "#9B6B6B",
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
    textDecorationLine: "underline",
  },
  withdrawalChip: {
    alignItems: "center",
    borderRadius: 999,
    borderWidth: 1,
    flexDirection: "row",
    gap: 8,
    paddingHorizontal: spacing.md,
    paddingVertical: 9,
  },
  withdrawalChipConfirmed: {
    backgroundColor: "#E7F8EC",
    borderColor: "#8ED4A4",
  },
  withdrawalChipRequested: {
    backgroundColor: "#EAF4FF",
    borderColor: "#A9C8E7",
  },
  withdrawalChipText: {
    fontSize: 12,
    fontFamily: "Inter_900Black",
    textTransform: "uppercase",
  },
  withdrawalChipTextConfirmed: {
    color: "#0F5F36",
  },
  withdrawalChipTextRequested: {
    color: "#2D5B8C",
  },
  withdrawalModalOverlay: {
    alignItems: "center",
    flex: 1,
    justifyContent: "center",
    padding: spacing.lg,
  },
  withdrawalModalBackdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(10,22,18,0.42)",
  },
  withdrawalModalCard: {
    backgroundColor: colors.surface,
    borderRadius: 20,
    padding: spacing.lg,
    width: "100%",
  },
  withdrawalModalTitle: {
    color: colors.primaryDark,
    fontSize: 19,
    fontFamily: "Inter_900Black",
    textAlign: "center",
  },
  withdrawalModalText: {
    color: colors.muted,
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
    lineHeight: 20,
    marginTop: spacing.sm,
    textAlign: "center",
  },
  withdrawalModalActions: {
    flexDirection: "row",
    gap: spacing.sm,
    marginTop: spacing.lg,
  },
  withdrawalModalButton: {
    alignItems: "center",
    borderRadius: 14,
    flex: 1,
    justifyContent: "center",
    minHeight: 46,
    paddingHorizontal: spacing.md,
  },
  withdrawalModalButtonSecondary: {
    backgroundColor: "#EEF2F0",
  },
  withdrawalModalButtonDanger: {
    backgroundColor: "#C94E4E",
  },
  withdrawalModalButtonPressed: {
    opacity: 0.88,
  },
  withdrawalModalButtonSecondaryText: {
    color: colors.primaryDark,
    fontSize: 13,
    fontFamily: "Inter_900Black",
    textTransform: "uppercase",
  },
  withdrawalModalButtonDangerText: {
    color: colors.surface,
    fontSize: 13,
    fontFamily: "Inter_900Black",
    textTransform: "uppercase",
  },
  registrationStepDescription: {
    color: colors.muted,
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
    lineHeight: 17,
    marginTop: 4,
    textAlign: "center",
  },
  registrationStepDescriptionActive: {
    color: "rgba(255,255,255,0.82)",
  },
  registrationStepStatusReady: {
    color: colors.primaryDark,
  },
  sectionButton: {
    marginTop: spacing.sm,
  },
  mpPayButton: {
    alignItems: "center",
    backgroundColor: "#F3FBF7",
    borderColor: "#BFE5CD",
    borderRadius: 999,
    borderWidth: 1,
    flexDirection: "row",
    gap: 8,
    justifyContent: "center",
    marginTop: spacing.sm,
    marginBottom: spacing.xs,
    minHeight: 44,
    paddingHorizontal: spacing.md,
  },
  mpPayButtonText: {
    color: "#1A7F5A",
    fontSize: 14,
    fontFamily: "Inter_800ExtraBold",
  },
  selectedPartnerCard: {
    alignItems: "center",
    backgroundColor: "#F5FAF7",
    borderColor: colors.border,
    borderRadius: 10,
    borderWidth: 1,
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: spacing.sm,
    padding: spacing.sm,
  },
  selectedPartnerCopy: {
    flex: 1,
  },
  selectedPartnerRemove: {
    color: "#B44B4B",
    fontSize: 12,
    fontFamily: "Inter_800ExtraBold",
  },
  selectedPartnerSubtitle: {
    color: colors.muted,
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
    marginTop: 2,
  },
  selectedPartnerTitle: {
    color: colors.text,
    fontSize: 13,
    fontFamily: "Inter_800ExtraBold",
  },
  maxPairsOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.lg,
  },
  maxPairsBackdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: colors.overlay,
  },
  maxPairsCard: {
    backgroundColor: colors.surface,
    borderColor: "#F2C94C",
    borderRadius: 24,
    borderWidth: 2,
    padding: spacing.lg,
    width: "100%",
  },
  maxPairsIcon: {
    alignItems: "center",
    alignSelf: "center",
    backgroundColor: "#FFD84D",
    borderColor: "#E0A400",
    borderRadius: 999,
    borderWidth: 2,
    height: 58,
    justifyContent: "center",
    marginBottom: spacing.sm,
    width: 58,
  },
  maxPairsIconText: {
    color: "#7A4300",
    fontSize: 34,
    fontFamily: "Inter_900Black",
    lineHeight: 38,
  },
  maxPairsTitle: {
    color: colors.text,
    fontSize: 20,
    fontFamily: "Inter_800ExtraBold",
    textAlign: "center",
  },
  maxPairsMessage: {
    color: colors.muted,
    fontSize: 14,
    lineHeight: 21,
    marginTop: spacing.sm,
    textAlign: "center",
  },
  maxPairsBold: {
    color: colors.text,
    fontFamily: "Inter_900Black",
  },
  maxPairsActions: {
    flexDirection: "row",
    gap: spacing.sm,
    marginTop: spacing.lg,
  },
  maxPairsBtnSecondary: {
    alignItems: "center",
    borderColor: colors.border,
    borderRadius: 14,
    borderWidth: 1,
    flex: 1,
    justifyContent: "center",
    minHeight: 44,
  },
  maxPairsBtnSecondaryText: {
    color: colors.muted,
    fontSize: 14,
    fontFamily: "Inter_700Bold",
  },
  maxPairsBtnPrimary: {
    alignItems: "center",
    backgroundColor: "#D99000",
    borderRadius: 14,
    flex: 1,
    justifyContent: "center",
    minHeight: 44,
  },
  maxPairsBtnPrimaryText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontFamily: "Inter_800ExtraBold",
  },
  maxPairsBtnPressed: {
    opacity: 0.85,
  },
});
