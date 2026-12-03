import { useCallback, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  SectionList,
  Share as NativeShare,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import AppText from "../components/AppText";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect } from "@react-navigation/native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";

import BottomQuickActionsBar, {
  BOTTOM_QUICK_ACTIONS_SPACE,
} from "../components/BottomQuickActionsBar";
import FeedbackModal from "../components/FeedbackModal";
import LeagueHeaderCard from "../components/LeagueHeaderCard";
import SectionHeader from "../components/SectionHeader";
import { colors, leagueColors, spacing } from "../config/theme";
import { useAuth } from "../context/AuthContext";
import { sendChatMessage } from "../services/chatService";
import {
  buildScheduleLabel,
  canManageLeague,
  getLeagueById,
  isLeagueParticipant,
  listLeagueRegistrationRequests,
  updateLeagueRegistrationRequestStatus,
  updateLeaguePlayers,
  updateLeaguePublicLinkConfig,
} from "../services/leaguesService";
import { listPlayers } from "../services/playersService";
import { buildLeagueShareMessage } from "../utils/leagueShareMessage";
import { formatPlayerShortName } from "../utils/playerDisplayName";

const DEFAULT_MINIMUM_LEAGUE_PLAYERS = 8;

function normalizeText(value = "") {
  return String(value).trim().toLowerCase();
}

function normalizePairNumber(value) {
  const parsedValue = Number.parseInt(value, 10);

  return Number.isInteger(parsedValue) && parsedValue > 0 ? parsedValue : null;
}

function formatCurrency(value = 0) {
  const amount = Number(value || 0);

  return amount.toLocaleString("es-AR", {
    currency: "ARS",
    maximumFractionDigits: 0,
    style: "currency",
  });
}

function buildLeagueSummaryText(league) {
  const scheduleLabel = buildScheduleLabel(league?.scheduleConfig || {});
  const paymentConfig = league?.paymentConfig || {};
  const registrationLine = paymentConfig.registrationFeeEnabled
    ? `Inscripcion: ${formatCurrency(paymentConfig.registrationFeeAmount)} (unica vez)`
    : "Inscripcion: no requiere";
  const roundPriceLine =
    Number(paymentConfig.roundPricePerPlayer || 0) > 0
      ? `Precio por fecha: ${formatCurrency(paymentConfig.roundPricePerPlayer)} por jugador`
      : "Precio por fecha: sin costo";

  return [`Dia y horario: ${scheduleLabel}`, registrationLine, roundPriceLine].join("\n");
}

function normalizeSexValue(value = "") {
  const normalizedValue = normalizeText(value);

  if (normalizedValue.startsWith("masculino") || normalizedValue.startsWith("cab")) {
    return "masculino";
  }

  if (normalizedValue.startsWith("femenino") || normalizedValue.startsWith("dam")) {
    return "femenino";
  }

  return "";
}

function isMixedSexValue(value = "") {
  const normalizedValue = normalizeText(value);

  return normalizedValue === "mixto" || normalizedValue === "mixta";
}

function buildPendingGuestValue(name = "", lastName = "") {
  return JSON.stringify({
    name: String(name || "").trim(),
    lastName: String(lastName || "").trim(),
  });
}

function parsePendingGuestValue(value = "") {
  try {
    const parsedValue = JSON.parse(value);

    return {
      name: String(parsedValue?.name || "").trim(),
      lastName: String(parsedValue?.lastName || "").trim(),
    };
  } catch (error) {
    return {
      name: String(value || "").trim(),
      lastName: "",
    };
  }
}

function formatPlayerFullName(player = {}) {
  return [player.nombre, player.apellido].filter(Boolean).join(" ") || "Jugador";
}

function buildRegisteredLeaguePlayer(player, sideOverride = "", pairNumber = null) {
  return {
    id: `registered-${player.id}`,
    type: "registered",
    linkedUserId: player.id,
    nombre: player.nombre || "Jugador",
    apellido: player.apellido || "",
    categoria: player.categoria || "",
    sexo: player.sexo || "",
    ciudad: player.ciudad || "",
    provincia: player.provincia || "",
    foto: player.foto || "",
    ladoJuego: sideOverride || player.ladoJuego || "ambos",
    ladoPreferido:
      sideOverride === "drive"
        ? "Drive"
        : sideOverride === "reves"
        ? "Reves"
        : player.ladoPreferido || "Ambos lados",
    pairNumber: normalizePairNumber(pairNumber),
  };
}

function buildGuestLeaguePlayer(name, sideOverride = "", pairNumber = null, lastName = "") {
  return {
    id: `guest-${Date.now()}`,
    type: "guest",
    linkedUserId: "",
    nombre: String(name || "").trim(),
    apellido: String(lastName || "").trim(),
    categoria: "",
    sexo: "",
    ciudad: "",
    provincia: "",
    foto: "",
    ladoJuego: sideOverride || "ambos",
    ladoPreferido: sideOverride === "drive" ? "Drive" : sideOverride === "reves" ? "Reves" : "Ambos lados",
    pairNumber: normalizePairNumber(pairNumber),
  };
}

export default function LeaguePlayersScreen({ navigation, route }) {
  const { userData } = useAuth();
  const insets = useSafeAreaInsets();
  const leagueId = route?.params?.leagueId || "";
  const fallbackLeagueName = route?.params?.leagueName || "Liga";
  const [league, setLeague] = useState(null);
  const [linkSettingsSaving, setLinkSettingsSaving] = useState(false);
  const [registeredPlayers, setRegisteredPlayers] = useState([]);
  const [registrationRequests, setRegistrationRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [query, setQuery] = useState("");
  const [isViewingParticipants, setIsViewingParticipants] = useState(false);
  const sectionListRef = useRef(null);
  const [guestModalVisible, setGuestModalVisible] = useState(false);
  const [guestName, setGuestName] = useState("");
  const [guestLastName, setGuestLastName] = useState("");
  const [sidePickerVisible, setSidePickerVisible] = useState(false);
  const [pairPickerVisible, setPairPickerVisible] = useState(false);
  const [expandedPairNumbers, setExpandedPairNumbers] = useState([]);
  const [pendingRegisteredPlayer, setPendingRegisteredPlayer] = useState(null);
  const [pendingGuestName, setPendingGuestName] = useState("");
  const [replacementTargetId, setReplacementTargetId] = useState("");
  const [feedback, setFeedback] = useState({
    visible: false,
    title: "",
    message: "",
    tone: "default",
  });

  useFocusEffect(
    useCallback(() => {
      let isMounted = true;

      const loadData = async () => {
        try {
          setLoading(true);
          const [leagueData, appPlayers] = await Promise.all([
            getLeagueById(leagueId),
            listPlayers(),
          ]);
          const requests = await listLeagueRegistrationRequests(leagueId);

          if (!isMounted) {
            return;
          }

          setLeague(leagueData);
          setRegisteredPlayers(appPlayers);
          setRegistrationRequests(requests);
        } catch (error) {
          if (isMounted) {
            setFeedback({
              visible: true,
              title: "No pudimos cargar los jugadores",
              message: error?.message || "Intenta nuevamente en unos instantes.",
              tone: "danger",
            });
          }
        } finally {
          if (isMounted) {
            setLoading(false);
          }
        }
      };

      loadData();

      return () => {
        isMounted = false;
      };
    }, [leagueId])
  );

  const showFeedback = (title, message, tone = "default") => {
    setFeedback({
      visible: true,
      title,
      message,
      tone,
    });
  };

  const leaguePlayers = league?.players || [];
  const minimumPlayersCount = Math.max(
    2,
    Number.parseInt(league?.fixtureConfig?.minPlayersCount, 10) || DEFAULT_MINIMUM_LEAGUE_PLAYERS
  );
  const canManage = league ? canManageLeague(league, userData) : false;
  const isIndividualLeague = league?.teamType === "individual";
  const isFreePositionLeague = isIndividualLeague && league?.individualSideMode === "libre";
  const isPairLeague = league?.teamType === "pair";
  const isMixedPairLeague = isPairLeague && isMixedSexValue(league?.sexo);
  const pairNumbers = useMemo(
    () => Array.from({ length: minimumPlayersCount }, (_, index) => index + 1),
    [minimumPlayersCount]
  );
  const pairGroups = useMemo(
    () =>
      pairNumbers.map((pairNumber) => ({
        pairNumber,
        players: leaguePlayers.filter(
          (player) => normalizePairNumber(player.pairNumber) === pairNumber
        ),
      })),
    [leaguePlayers, pairNumbers]
  );
  const pairPickerGroups = useMemo(() => {
    const maxExistingPairNumber = leaguePlayers.reduce(
      (highest, player) => Math.max(highest, normalizePairNumber(player.pairNumber) || 0),
      minimumPlayersCount
    );
    const pickerPairNumbers = Array.from(
      { length: maxExistingPairNumber + 1 },
      (_, index) => index + 1
    );

    return pickerPairNumbers.map((pairNumber) => ({
      pairNumber,
      players: leaguePlayers.filter(
        (player) => normalizePairNumber(player.pairNumber) === pairNumber
      ),
    }));
  }, [leaguePlayers, minimumPlayersCount]);
  const completePairsCount = pairGroups.filter((pair) => pair.players.length >= 2).length;
  const pairPlayersTargetCount = minimumPlayersCount * 2;
  const currentCount = isPairLeague ? completePairsCount : leaguePlayers.length;
  const missingPlayersCount = isPairLeague
    ? Math.max(0, pairPlayersTargetCount - leaguePlayers.length)
    : Math.max(0, minimumPlayersCount - currentCount);
  const sideTargetCount = Math.ceil(minimumPlayersCount / 2);
  const driveCount = leaguePlayers.filter((player) => player.ladoJuego === "drive").length;
  const revesCount = leaguePlayers.filter((player) => player.ladoJuego === "reves").length;
  const pendingRegistrationRequests = registrationRequests.filter(
    (request) => request.status === "pending"
  );
  const registeredPlayersById = useMemo(
    () =>
      registeredPlayers.reduce((accumulator, player) => {
        if (player?.id) {
          accumulator[normalizeText(player.id)] = player;
        }
        return accumulator;
      }, {}),
    [registeredPlayers]
  );

  const getRegisteredProfileForPlayer = useCallback(
    (player = {}) => {
      const playerKey = normalizeText(player.linkedUserId || player.id || "");

      if (!playerKey) {
        return null;
      }

      return registeredPlayersById[playerKey] || null;
    },
    [registeredPlayersById]
  );

  const handleOpenPlayerProfile = useCallback(
    (player = {}) => {
      const registeredProfile = getRegisteredProfileForPlayer(player);

      if (!registeredProfile) {
        return;
      }

      navigation.navigate("PlayerDetail", {
        player: registeredProfile,
        playerId: registeredProfile.id,
        leagueId: league?.id || "",
        leagueName: league?.nombre || fallbackLeagueName || "",
        isLeagueMember: isLeagueParticipant(league, { uid: registeredProfile.id }),
      });
    },
    [fallbackLeagueName, getRegisteredProfileForPlayer, league, navigation]
  );

  const filteredRegisteredPlayers = useMemo(() => {
    const normalizedQuery = normalizeText(query);

    return registeredPlayers
      .filter((player) => {
        if (!normalizedQuery) {
          return true;
        }

        return (
          normalizeText(`${player.nombre || ""} ${player.apellido || ""}`).includes(normalizedQuery) ||
          normalizeText(player.categoria).includes(normalizedQuery) ||
          normalizeText(player.ciudad).includes(normalizedQuery)
        );
      })
      .sort((a, b) =>
        normalizeText(`${a.nombre || ""} ${a.apellido || ""}`).localeCompare(
          normalizeText(`${b.nombre || ""} ${b.apellido || ""}`)
        )
      );
  }, [query, registeredPlayers]);

  const persistPlayers = async (nextPlayers, successMessage) => {
    if (!league?.id) {
      return;
    }

    try {
      setSaving(true);
      await updateLeaguePlayers(league.id, nextPlayers);
      setLeague((current) =>
        current
          ? {
              ...current,
              players: nextPlayers,
            }
          : current
      );

      if (successMessage) {
        showFeedback("Jugadores actualizados", successMessage, "success");
      }
    } catch (error) {
      showFeedback(
        "No pudimos guardar los jugadores",
        error?.message || "Intenta nuevamente en unos instantes.",
        "danger"
      );
    } finally {
      setSaving(false);
    }
  };

  const getMixedPairCompatibility = (player, pairNumber, targetPlayerId = "") => {
    if (!isMixedPairLeague || !pairNumber || !player) {
      return { valid: true };
    }

    const playerSex = normalizeSexValue(player.sexo);

    if (!playerSex) {
      return { valid: true };
    }

    const samePairPlayers = leaguePlayers.filter(
      (entry) =>
        entry.id !== targetPlayerId &&
        normalizePairNumber(entry.pairNumber) === normalizePairNumber(pairNumber)
    );
    const sameSexPartner = samePairPlayers.find(
      (entry) => normalizeSexValue(entry.sexo) === playerSex
    );

    if (!sameSexPartner) {
      return { valid: true };
    }

    return {
      valid: false,
      message:
        "Esta liga es mixta. No puedes asignar dos jugadores registrados del mismo sexo en la misma pareja.",
    };
  };

  const showMixedPairCompatibilityError = (message) => {
    showFeedback("Pareja mixta requerida", message, "danger");
  };

  const addRegisteredPlayerToLeague = async (player, sideOverride = "", pairNumber = null) => {
    if (!canManage) {
      return;
    }

    const alreadyExists = leaguePlayers.some(
      (entry) =>
        entry.id !== replacementTargetId &&
        normalizeText(entry.linkedUserId) === normalizeText(player.id)
    );

    if (alreadyExists && !replacementTargetId) {
      showFeedback(
        "Jugador repetido",
        "Ese jugador ya forma parte de la liga.",
        "danger"
      );
      return;
    }

    const replacementTarget = leaguePlayers.find((entry) => entry.id === replacementTargetId);
    const targetPairNumber = pairNumber || replacementTarget?.pairNumber || null;
    const compatibility = getMixedPairCompatibility(
      player,
      targetPairNumber,
      replacementTargetId
    );

    if (!compatibility.valid) {
      showMixedPairCompatibilityError(compatibility.message);
      return;
    }

    const registeredLeaguePlayer = buildRegisteredLeaguePlayer(
      player,
      sideOverride || replacementTarget?.ladoJuego || "",
      targetPairNumber
    );

    if (replacementTargetId) {
      if (alreadyExists) {
        showFeedback(
          "Jugador repetido",
          "Ese jugador ya forma parte de la liga y no puede reemplazar a otro sin duplicarse.",
          "danger"
        );
        return;
      }

      const nextPlayers = leaguePlayers.map((entry) =>
        entry.id === replacementTargetId ? registeredLeaguePlayer : entry
      );
      setReplacementTargetId("");
      await persistPlayers(nextPlayers);
      return;
    }

    await persistPlayers([...leaguePlayers, registeredLeaguePlayer]);
  };

  const handleAddRegisteredPlayer = async (player) => {
    if (isIndividualLeague && !isFreePositionLeague) {
      setPendingRegisteredPlayer(player);
      setPendingGuestName("");
      setSidePickerVisible(true);
      return;
    }

    if (isPairLeague) {
      setPendingRegisteredPlayer(player);
      setPendingGuestName("");
      setPairPickerVisible(true);
      return;
    }

    await addRegisteredPlayerToLeague(player);
  };

  const handleRemovePlayer = async (playerId) => {
    if (!canManage) {
      return;
    }

    const nextPlayers = leaguePlayers.filter((entry) => entry.id !== playerId);
    if (replacementTargetId === playerId) {
      setReplacementTargetId("");
    }
    await persistPlayers(nextPlayers);
  };

  const createGuestPlayerInLeague = async (
    name,
    sideOverride = "",
    pairNumber = null,
    lastName = ""
  ) => {
    if (!canManage) {
      return;
    }

    // Cerrar el modal de jugador invitado antes de avisar: en iOS el
    // FeedbackModal no puede presentarse arriba de este Modal si se queda
    // abierto.
    const normalizedName = String(name || "").trim();

    if (!normalizedName) {
      setGuestModalVisible(false);
      showFeedback("Falta el nombre", "Escribe el nombre del jugador para agregarlo.", "danger");
      return;
    }

    const normalizedLastName = String(lastName || "").trim();

    if (!normalizedLastName) {
      setGuestModalVisible(false);
      showFeedback("Falta el apellido", "Escribe el apellido del jugador para agregarlo.", "danger");
      return;
    }

    const alreadyExists = leaguePlayers.some(
      (entry) =>
        normalizeText(`${entry.nombre || ""} ${entry.apellido || ""}`) ===
        normalizeText(`${normalizedName} ${normalizedLastName}`)
    );

    if (alreadyExists) {
      setGuestModalVisible(false);
      showFeedback(
        "Jugador repetido",
        "Ya existe un jugador con ese nombre dentro de la liga.",
        "danger"
      );
      return;
    }

    const nextPlayers = [
      ...leaguePlayers,
      buildGuestLeaguePlayer(normalizedName, sideOverride, pairNumber, lastName),
    ];
    setGuestName("");
    setGuestLastName("");
    setGuestModalVisible(false);
    await persistPlayers(nextPlayers);
  };

  const handleCreateGuestPlayer = async () => {
    const normalizedName = String(guestName || "").trim();
    const normalizedLastName = String(guestLastName || "").trim();

    if (!normalizedName) {
      setGuestModalVisible(false);
      showFeedback("Falta el nombre", "Escribe el nombre del jugador para agregarlo.", "danger");
      return;
    }

    if (!normalizedLastName) {
      setGuestModalVisible(false);
      showFeedback("Falta el apellido", "Escribe el apellido del jugador para agregarlo.", "danger");
      return;
    }

    if (isIndividualLeague && !isFreePositionLeague) {
      setGuestModalVisible(false);
      setPendingRegisteredPlayer(null);
      setPendingGuestName(buildPendingGuestValue(normalizedName, normalizedLastName));
      setGuestName("");
      setGuestLastName("");
      setSidePickerVisible(true);
      return;
    }

    if (isPairLeague) {
      setGuestModalVisible(false);
      setPendingRegisteredPlayer(null);
      setPendingGuestName(buildPendingGuestValue(normalizedName, normalizedLastName));
      setGuestName("");
      setGuestLastName("");
      setPairPickerVisible(true);
      return;
    }

    await createGuestPlayerInLeague(normalizedName, "", null, normalizedLastName);
  };

  const handleSelectLeagueSide = async (side) => {
    setSidePickerVisible(false);

    if (pendingRegisteredPlayer) {
      const nextPlayer = pendingRegisteredPlayer;
      setPendingRegisteredPlayer(null);
      await addRegisteredPlayerToLeague(nextPlayer, side);
      return;
    }

    if (pendingGuestName) {
      const nextGuest = parsePendingGuestValue(pendingGuestName);
      setPendingGuestName("");
      await createGuestPlayerInLeague(nextGuest.name, side, null, nextGuest.lastName);
    }
  };

  const handleSelectPairNumber = async (pairNumber) => {
    setPairPickerVisible(false);
    setExpandedPairNumbers((current) =>
      current.includes(pairNumber) ? current : [...current, pairNumber]
    );

    if (pendingRegisteredPlayer) {
      const nextPlayer = pendingRegisteredPlayer;
      setPendingRegisteredPlayer(null);
      await addRegisteredPlayerToLeague(nextPlayer, "", pairNumber);
      return;
    }

    if (pendingGuestName) {
      const nextGuest = parsePendingGuestValue(pendingGuestName);
      setPendingGuestName("");
      await createGuestPlayerInLeague(nextGuest.name, "", pairNumber, nextGuest.lastName);
    }
  };

  const togglePairExpanded = (pairNumber) => {
    setExpandedPairNumbers((current) =>
      current.includes(pairNumber)
        ? current.filter((item) => item !== pairNumber)
        : [...current, pairNumber]
    );
  };

  const renderPlayerAvatar = (player, style) => {
    const registeredProfile = getRegisteredProfileForPlayer(player);
    const photoUri = registeredProfile?.foto || player?.foto || "";

    if (photoUri) {
      return <Image source={{ uri: photoUri }} style={[styles.playerAvatar, style]} />;
    }

    return (
      <View style={[styles.playerAvatarFallback, style]}>
        <Ionicons color="#9CA3AF" name="person" size={16} />
      </View>
    );
  };

  const renderLeaguePlayer = ({ item, index }) => {
    const hasProfile = Boolean(getRegisteredProfileForPlayer(item));

    return (
    <Pressable
      disabled={!hasProfile}
      onPress={() => handleOpenPlayerProfile(item)}
      style={({ pressed }) => [
        styles.leaguePlayerCard,
        pressed && hasProfile ? styles.profilePressablePressed : null,
      ]}
    >
      <View style={styles.leaguePlayerHeader}>
        <View style={styles.playerIdentity}>
          {renderPlayerAvatar(item, styles.leaguePlayerAvatar)}
          <View style={styles.playerCopy}>
            <AppText style={styles.playerName}>{formatPlayerShortName(item)}</AppText>
            <AppText style={styles.playerMeta}>
              {item.type === "registered"
                ? "Toca para ver perfil"
                : "Solo visible en esta liga"}
            </AppText>
          </View>
        </View>

        <View style={styles.playerActions}>
          {item.type === "guest" ? (
            <Pressable
              disabled={saving}
              onPress={(event) => {
                event.stopPropagation?.();
                setReplacementTargetId((current) => (current === item.id ? "" : item.id))
              }}
              style={({ pressed }) => [
                styles.smallActionButton,
                replacementTargetId === item.id ? styles.smallActionButtonPrimary : null,
                pressed ? styles.smallActionButtonPressed : null,
              ]}
            >
              <Ionicons
                color={replacementTargetId === item.id ? colors.surface : leagueColors.primaryDark}
                name="swap-horizontal-outline"
                size={15}
              />
            </Pressable>
          ) : null}
          <Pressable
            disabled={saving}
            onPress={(event) => {
              event.stopPropagation?.();
              handleRemovePlayer(item.id);
            }}
            style={({ pressed }) => [
              styles.smallActionButton,
              styles.smallActionButtonDanger,
              pressed ? styles.smallActionButtonPressed : null,
            ]}
          >
            <Ionicons color={colors.danger} name="trash-outline" size={15} />
          </Pressable>
        </View>
      </View>

      <View style={styles.playerBadgesRow}>
        <View style={styles.playerBadge}>
          <AppText style={styles.playerBadgeText}>#{index + 1}</AppText>
        </View>
        {item.categoria ? (
          <View style={styles.playerBadge}>
            <AppText style={styles.playerBadgeText}>{item.categoria}</AppText>
          </View>
        ) : null}
        {item.sexo ? (
          <View style={styles.playerBadgeSecondary}>
            <AppText style={styles.playerBadgeSecondaryText}>{item.sexo}</AppText>
          </View>
        ) : null}
        {isIndividualLeague && !isFreePositionLeague && item.ladoJuego !== "ambos" ? (
          <View style={styles.playerBadge}>
            <AppText style={styles.playerBadgeText}>
              {item.ladoJuego === "drive" ? "Drive" : "Reves"}
            </AppText>
          </View>
        ) : null}
      </View>

      {item.ciudad ? (
        <AppText style={styles.playerLocation}>
          {item.ciudad}
          {item.provincia ? `, ${item.provincia}` : ""}
        </AppText>
      ) : null}

      {replacementTargetId === item.id ? (
        <AppText style={styles.replacementHint}>
          Selecciona abajo un jugador registrado para reemplazar este nombre manual.
        </AppText>
      ) : null}
    </Pressable>
    );
  };

  const renderRegisteredPlayer = ({ item }) => {
    const alreadyAdded = leaguePlayers.some(
      (entry) => normalizeText(entry.linkedUserId) === normalizeText(item.id)
    );

    return (
      <View style={styles.searchPlayerCard}>
        <Pressable
          onPress={() => handleOpenPlayerProfile(item)}
          style={({ pressed }) => [
            styles.searchPlayerProfileArea,
            pressed ? styles.profilePressablePressed : null,
          ]}
        >
          {renderPlayerAvatar(item, styles.searchPlayerAvatar)}
          <View style={styles.searchPlayerCopy}>
          <AppText style={styles.searchPlayerName}>{formatPlayerFullName(item)}</AppText>
          <AppText style={styles.searchPlayerMeta}>
            {item.categoria} - {item.ciudad}
          </AppText>
          </View>
        </Pressable>
        <Pressable
          disabled={saving || (alreadyAdded && !replacementTargetId)}
          onPress={() => handleAddRegisteredPlayer(item)}
          style={({ pressed }) => [
            styles.addPlayerButton,
            alreadyAdded && !replacementTargetId ? styles.addPlayerButtonDisabled : null,
            pressed ? styles.smallActionButtonPressed : null,
          ]}
        >
          <Ionicons color={colors.surface} name={replacementTargetId ? "swap-horizontal" : "add"} size={16} />
          <AppText style={styles.addPlayerButtonText}>
            {replacementTargetId ? "Reemplazar" : alreadyAdded ? "Agregado" : "Agregar"}
          </AppText>
        </Pressable>
      </View>
    );
  };

  const renderPairGroup = ({ item }) => {
    const pairPlayers = item.players.slice(0, 2);
    const freeSlots = Math.max(0, 2 - pairPlayers.length);
    const isExpanded = expandedPairNumbers.includes(item.pairNumber);

    return (
      <View style={styles.pairCard}>
        <Pressable
          onPress={() => togglePairExpanded(item.pairNumber)}
          style={({ pressed }) => [styles.pairCardHeader, pressed ? styles.smallActionButtonPressed : null]}
        >
          <View>
            <AppText style={styles.pairCardTitle}>Pareja {item.pairNumber}</AppText>
            <AppText style={styles.pairCardStatus}>
              {pairPlayers.length === 2 ? "Completa" : `${freeSlots} libre${freeSlots > 1 ? "s" : ""}`}
            </AppText>
          </View>
          <Ionicons
            color={leagueColors.primaryDark}
            name={isExpanded ? "chevron-up" : "chevron-down"}
            size={18}
          />
        </Pressable>

        {isExpanded ? (
          <>
            {pairPlayers.map((player, index) => {
              const hasProfile = Boolean(getRegisteredProfileForPlayer(player));

              return (
              <Pressable
                disabled={!hasProfile}
                key={player.id}
                onPress={() => handleOpenPlayerProfile(player)}
                style={({ pressed }) => [
                  styles.pairSlotRow,
                  pressed && hasProfile ? styles.profilePressablePressed : null,
                ]}
              >
                {renderPlayerAvatar(player, styles.pairPlayerAvatar)}
                <View style={styles.pairSlotCopy}>
                  <AppText style={styles.playerName}>{formatPlayerShortName(player)}</AppText>
                  <AppText style={styles.playerMeta}>
                    {player.type === "registered"
                      ? "Toca para ver perfil"
                      : "Solo visible en esta liga"}
                  </AppText>
                </View>
                {player.type === "guest" ? (
                  <Pressable
                    disabled={saving}
                    onPress={(event) => {
                      event.stopPropagation?.();
                      setReplacementTargetId((current) => (current === player.id ? "" : player.id))
                    }}
                    style={({ pressed }) => [
                      styles.smallActionButton,
                      replacementTargetId === player.id ? styles.smallActionButtonPrimary : null,
                      pressed ? styles.smallActionButtonPressed : null,
                    ]}
                  >
                    <Ionicons
                      color={replacementTargetId === player.id ? colors.surface : leagueColors.primaryDark}
                      name="swap-horizontal-outline"
                      size={15}
                    />
                  </Pressable>
                ) : null}
                <Pressable
                  disabled={saving}
                  onPress={(event) => {
                    event.stopPropagation?.();
                    handleRemovePlayer(player.id);
                  }}
                  style={({ pressed }) => [
                    styles.smallActionButton,
                    styles.smallActionButtonDanger,
                    pressed ? styles.smallActionButtonPressed : null,
                  ]}
                >
                  <Ionicons color={colors.danger} name="trash-outline" size={15} />
                </Pressable>
              </Pressable>
              );
            })}

            {Array.from({ length: freeSlots }, (_, index) => (
              <View key={`free-${item.pairNumber}-${index}`} style={styles.pairSlotRow}>
                <View style={styles.freeSlotAvatar}>
                  <Ionicons color={colors.muted} name="person-outline" size={14} />
                </View>
                <View style={styles.pairSlotCopy}>
                  <AppText style={styles.freeSlotTitle}>Libre</AppText>
                  <AppText style={styles.playerMeta}>Agrega un jugador para completar la pareja.</AppText>
                </View>
              </View>
            ))}
          </>
        ) : (
          <View style={styles.collapsedPairPlayers}>
            {pairPlayers.length > 0 ? (
              pairPlayers.map((player) => {
                const hasProfile = Boolean(getRegisteredProfileForPlayer(player));

                return (
                <Pressable
                  disabled={!hasProfile}
                  key={player.id}
                  onPress={() => handleOpenPlayerProfile(player)}
                  style={({ pressed }) => [
                    styles.collapsedPairPlayer,
                    pressed && hasProfile ? styles.profilePressablePressed : null,
                  ]}
                >
                  {renderPlayerAvatar(player, styles.collapsedPlayerAvatar)}
                  <AppText numberOfLines={1} style={styles.collapsedPairPlayerName}>
                    {formatPlayerShortName(player)}
                  </AppText>
                </Pressable>
                );
              })
            ) : (
              <AppText style={styles.collapsedPairEmpty}>Sin jugadores asignados</AppText>
            )}
          </View>
        )}

        {pairPlayers.some((player) => replacementTargetId === player.id) ? (
          <AppText style={styles.replacementHint}>
            Selecciona abajo un jugador registrado para reemplazar este nombre manual.
          </AppText>
        ) : null}
      </View>
    );
  };

  const renderPairPickerGroup = (pair) => {
    const pairPlayers = pair.players.slice(0, 2);
    const freeSlots = Math.max(0, 2 - pairPlayers.length);
    const mixedCompatibility = getMixedPairCompatibility(
      pendingRegisteredPlayer,
      pair.pairNumber,
      replacementTargetId
    );
    const isMixedPairDisabled = Boolean(pendingRegisteredPlayer) && !mixedCompatibility.valid;
    const isDisabled = pairPlayers.length >= 2 || isMixedPairDisabled;
    const pairStatusText = pairPlayers.length >= 2
      ? "Completa"
      : `${freeSlots} libre${freeSlots > 1 ? "s" : ""}`;

    return (
      <View key={pair.pairNumber} style={[styles.pairCard, styles.pairPickerCard]}>
        <View style={styles.pairCardHeader}>
          <View>
            <AppText style={styles.pairCardTitle}>Pareja {pair.pairNumber}</AppText>
            <AppText style={styles.pairCardStatus}>{pairStatusText}</AppText>
          </View>
          <Pressable
            disabled={isDisabled}
            onPress={() => handleSelectPairNumber(pair.pairNumber)}
            style={({ pressed }) => [
              styles.assignPairButton,
              isDisabled ? styles.assignPairButtonDisabled : null,
              pressed && !isDisabled ? styles.smallActionButtonPressed : null,
            ]}
          >
            <AppText style={styles.assignPairButtonText}>
              {isMixedPairDisabled ? "Bloqueada" : pairPlayers.length >= 2 ? "Completa" : "Asignar aqui"}
            </AppText>
          </Pressable>
        </View>

        {pairPlayers.map((player) => {
          const hasProfile = Boolean(getRegisteredProfileForPlayer(player));

          return (
          <Pressable
            disabled={!hasProfile}
            key={player.id}
            onPress={() => handleOpenPlayerProfile(player)}
            style={({ pressed }) => [
              styles.pairSlotRow,
              pressed && hasProfile ? styles.profilePressablePressed : null,
            ]}
          >
            {renderPlayerAvatar(player, styles.pairPlayerAvatar)}
            <View style={styles.pairSlotCopy}>
              <AppText style={styles.playerName}>{formatPlayerShortName(player)}</AppText>
              <AppText style={styles.playerMeta}>
                {player.type === "registered" ? "Toca para ver perfil" : "Solo visible en esta liga"}
                {player.registrationSource === "public_link" ? " - Via link" : ""}
              </AppText>
            </View>
          </Pressable>
          );
        })}

        {Array.from({ length: freeSlots }, (_, index) => (
          <Pressable
            key={`picker-free-${pair.pairNumber}-${index}`}
            disabled={isDisabled}
            onPress={() => handleSelectPairNumber(pair.pairNumber)}
            style={({ pressed }) => [
              styles.pairSlotRow,
              styles.freePairSlotButton,
              pairPlayers.length >= 2 ? styles.freePairSlotButtonDisabled : null,
              pressed && !isDisabled ? styles.smallActionButtonPressed : null,
            ]}
          >
            <View style={styles.freeSlotAvatar}>
              <Ionicons color={colors.muted} name="person-outline" size={14} />
            </View>
            <View style={styles.pairSlotCopy}>
              <AppText style={styles.freeSlotTitle}>Libre</AppText>
              <AppText style={styles.playerMeta}>
                {isMixedPairDisabled
                  ? "Liga mixta requiere un jugador de diferente sexo"
                  : "Toca aca para asignar a esta pareja."}
              </AppText>
            </View>
          </Pressable>
        ))}
      </View>
    );
  };

  const buildLeaguePlayerFromRequestPlayer = (player = {}, pairNumber = null, requestIndex = 0) => {
    const linkedUserId = player.linkedUserId || player.id || "";

    return {
      id: linkedUserId ? `registered-${linkedUserId}` : `guest-${Date.now()}-${requestIndex}`,
      type: linkedUserId ? "registered" : "guest",
      linkedUserId,
      nombre: player.nombre || "Jugador",
      apellido: player.apellido || "",
      telefono: player.telefono || "",
      email: player.email || "",
      categoria: player.categoria || "",
      sexo: player.sexo || "",
      ciudad: player.ciudad || "",
      provincia: player.provincia || "",
      foto: player.foto || "",
      ladoJuego: player.ladoJuego || "ambos",
      ladoPreferido: player.ladoPreferido || "Ambos lados",
      pairNumber: normalizePairNumber(pairNumber),
      registrationSource: player.registrationSource || "",
    };
  };

  const notifyLeagueRegistrationConfirmed = async (request) => {
    const organizerId = userData?.uid || "";
    const organizerName = userData?.name || "Organizador";
    const leagueName = league?.nombre || fallbackLeagueName || "la liga";
    const contacts = [request.requester, request.partner].filter(
      (player) => player?.linkedUserId || player?.id
    );
    const text = `Tu inscripcion a ${leagueName} fue confirmada por el organizador.\n\n${buildLeagueSummaryText(
      league
    )}`;

    await Promise.all(
      contacts.map((player) =>
        sendChatMessage({
          currentUserId: organizerId,
          currentUserName: organizerName,
          otherUserId: player.linkedUserId || player.id,
          otherUserName: formatPlayerShortName(player),
          text,
        }).catch(() => null)
      )
    );
  };

  const notifyLeagueRegistrationRejected = async (request) => {
    const organizerId = userData?.uid || "";
    const organizerName = userData?.name || "Organizador";
    const leagueName = league?.nombre || fallbackLeagueName || "la liga";
    const contacts = [request.requester, request.partner].filter(
      (player) => player?.linkedUserId || player?.id
    );

    await Promise.all(
      contacts.map((player) =>
        sendChatMessage({
          currentUserId: organizerId,
          currentUserName: organizerName,
          otherUserId: player.linkedUserId || player.id,
          otherUserName: formatPlayerShortName(player),
          text: `Tu inscripcion a ${leagueName} no fue aceptada por el organizador.`,
        }).catch(() => null)
      )
    );
  };

  const handleConfirmRegistrationRequest = async (request) => {
    if (!league || saving) {
      return;
    }

    const nextPairNumber =
      isPairLeague
        ? Math.max(0, ...leaguePlayers.map((player) => normalizePairNumber(player.pairNumber) || 0)) + 1
        : null;
    const playersToAdd =
      isPairLeague && request.partner
        ? [
            buildLeaguePlayerFromRequestPlayer(request.requester, nextPairNumber, 0),
            buildLeaguePlayerFromRequestPlayer(request.partner, nextPairNumber, 1),
          ]
        : [buildLeaguePlayerFromRequestPlayer(request.requester, null, 0)];

    try {
      setSaving(true);
      const nextPlayers = [...leaguePlayers, ...playersToAdd];
      await updateLeaguePlayers(league.id, nextPlayers);
      await updateLeagueRegistrationRequestStatus(request.id, "confirmed");
      await notifyLeagueRegistrationConfirmed(request);
      setLeague((current) => ({ ...current, players: nextPlayers }));
      setRegistrationRequests((current) =>
        current.map((item) => (item.id === request.id ? { ...item, status: "confirmed" } : item))
      );
      showFeedback("Inscripcion confirmada", "El jugador ya quedo cargado en la liga.", "success");
    } catch (error) {
      showFeedback("No pudimos confirmar", "Intenta nuevamente en unos instantes.", "danger");
    } finally {
      setSaving(false);
    }
  };

  const handleRejectRegistrationRequest = async (request) => {
    try {
      await updateLeagueRegistrationRequestStatus(request.id, "rejected");
      await notifyLeagueRegistrationRejected(request);
      setRegistrationRequests((current) =>
        current.map((item) => (item.id === request.id ? { ...item, status: "rejected" } : item))
      );
    } catch (error) {
      showFeedback("No pudimos rechazar", "Intenta nuevamente en unos instantes.", "danger");
    }
  };

  const publicLinkConfig = league?.publicLinkConfig || {
    registrationEnabled: false,
    manualApproval: true,
    followEnabled: true,
  };
  const leagueRegistrationUrl = league?.id
    ? `https://www.padelnexo.com.ar/liga/${league.id}`
    : "";

  const handleTogglePublicLinkSetting = async (key) => {
    if (!league || linkSettingsSaving) {
      return;
    }

    const nextConfig = { ...publicLinkConfig, [key]: !publicLinkConfig[key] };

    try {
      setLinkSettingsSaving(true);
      await updateLeaguePublicLinkConfig(league.id, nextConfig);
      setLeague((current) => ({ ...current, publicLinkConfig: nextConfig }));
    } catch (error) {
      showFeedback("No pudimos guardar", "Intenta nuevamente en unos instantes.", "danger");
    } finally {
      setLinkSettingsSaving(false);
    }
  };

  const handleShareLeagueLink = async () => {
    if (!league) {
      return;
    }

    try {
      await NativeShare.share({ message: buildLeagueShareMessage(league, leagueRegistrationUrl) });
    } catch (error) {
      // El usuario cerro el panel de compartir; no hace falta avisar nada.
    }
  };

  const playerListSections = [
    {
      key: "search",
      title: "Jugadores registrados en la app",
      data: isViewingParticipants ? [] : filteredRegisteredPlayers,
      renderItem: renderRegisteredPlayer,
      keyExtractor: (item) => `search-${item.id}`,
    },
    {
      key: "current",
      title: isPairLeague ? "Parejas actuales" : "Listado actual",
      data: isPairLeague ? pairGroups : leaguePlayers,
      renderItem: isPairLeague ? renderPairGroup : renderLeaguePlayer,
      keyExtractor: (item) =>
        isPairLeague ? `current-pair-${item.pairNumber}` : `current-${item.id}`,
    },
  ];

  // Los 2 intentos anteriores (scrollToLocation solo, y onLayout+scrollTo)
  // dependian de medir la posicion exacta de la seccion "current" dentro de
  // la lista, algo que no es confiable con alturas de item variables ni con
  // las APIs de scroll responder en esta version de React Native. En vez de
  // medir nada, directamente ocultamos la seccion de busqueda (que es la que
  // puede tener cientos de jugadores registrados) y volvemos al inicio de
  // la lista con scrollToOffset, que no necesita medir ningun item.
  const scrollToCurrentParticipants = () => {
    setIsViewingParticipants(true);

    try {
      sectionListRef.current?.scrollToOffset?.({ animated: true, offset: 0 });
    } catch (error) {
      // El usuario ya ve el listado actual arriba de todo, no hace falta mas.
    }
  };

  const handleSearchQueryChange = (value) => {
    setQuery(value);

    if (isViewingParticipants) {
      setIsViewingParticipants(false);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <SectionHeader onBack={() => navigation.goBack()} subtitle="Jugadores liga" />
      <View style={styles.backgroundOrbTop} />
      <View style={styles.backgroundOrbBottom} />

      <View style={styles.container}>
        <LeagueHeaderCard
          category={league?.categoria}
          complexName={league?.complejoNombre}
          league={league}
          organizerLogoUrl={league?.organizerLogoUrl || userData?.organizerLogoUrl || ""}
          sex={league?.sexo}
          title={league?.nombre || fallbackLeagueName}
          teamType={league?.teamType}
        >
          <AppText style={styles.summaryText}>
            {isPairLeague
              ? `Parejas completas cargadas ${currentCount}/${minimumPlayersCount}`
              : `Jugadores cargados ${currentCount}/${minimumPlayersCount}`}
          </AppText>
          {isIndividualLeague && !isFreePositionLeague ? (
            <View style={styles.sideSummaryRow}>
              <AppText style={styles.sideSummaryText}>Drive {driveCount}/{sideTargetCount}</AppText>
              <AppText style={styles.sideSummaryText}>Reves {revesCount}/{sideTargetCount}</AppText>
            </View>
          ) : null}
        </LeagueHeaderCard>
        <AppText
          style={[
            styles.summaryStatus,
            missingPlayersCount === 0 ? styles.summaryStatusReady : styles.summaryStatusPending,
          ]}
        >
          {missingPlayersCount === 0
            ? "Minimo completo."
            : isPairLeague
            ? `Faltan ${missingPlayersCount} jugadores para llegar a ${pairPlayersTargetCount}.`
            : `Faltan ${missingPlayersCount} jugadores para llegar a ${minimumPlayersCount}.`}
        </AppText>

        {!canManage && !loading ? (
          <View style={styles.warningCard}>
            <AppText style={styles.warningText}>
              Solo el organizador creador o un administrador puede modificar los jugadores de esta liga.
            </AppText>
          </View>
        ) : null}

        {canManage && league ? (
          <View style={styles.linkSettingsCard}>
            <AppText style={styles.linkSettingsTitle}>Link de la liga</AppText>

            <Pressable
              onPress={handleShareLeagueLink}
              style={({ pressed }) => [
                styles.shareLinkButton,
                pressed ? styles.shareLinkButtonPressed : null,
              ]}
            >
              <Ionicons color={leagueColors.primaryDark} name="link-outline" size={18} />
              <AppText style={styles.shareLinkButtonText}>Compartir link de inscripcion</AppText>
            </Pressable>

            <View style={styles.linkSettingRow}>
              <View style={styles.linkSettingCopy}>
                <AppText style={styles.linkSettingLabel}>Inscripcion por link</AppText>
                <AppText style={styles.linkSettingHelper}>
                  Los jugadores pueden anotarse desde el link, sin descargar la app.
                </AppText>
              </View>
              <Pressable
                disabled={linkSettingsSaving}
                onPress={() => handleTogglePublicLinkSetting("registrationEnabled")}
                style={[
                  styles.linkSettingSwitch,
                  publicLinkConfig.registrationEnabled ? styles.linkSettingSwitchOn : null,
                ]}
              >
                <AppText
                  style={[
                    styles.linkSettingSwitchText,
                    publicLinkConfig.registrationEnabled ? styles.linkSettingSwitchTextOn : null,
                  ]}
                >
                  {publicLinkConfig.registrationEnabled ? "Activado" : "Desactivado"}
                </AppText>
              </Pressable>
            </View>

            <View style={styles.linkSettingRow}>
              <View style={styles.linkSettingCopy}>
                <AppText style={styles.linkSettingLabel}>Seguir la liga desde el link</AppText>
                <AppText style={styles.linkSettingHelper}>
                  Cualquiera con el link puede ver posiciones, fixture y resultados, sin descargar la
                  app. No se muestran telefonos ni emails.
                </AppText>
              </View>
              <Pressable
                disabled={linkSettingsSaving}
                onPress={() => handleTogglePublicLinkSetting("followEnabled")}
                style={[
                  styles.linkSettingSwitch,
                  publicLinkConfig.followEnabled ? styles.linkSettingSwitchOn : null,
                ]}
              >
                <AppText
                  style={[
                    styles.linkSettingSwitchText,
                    publicLinkConfig.followEnabled ? styles.linkSettingSwitchTextOn : null,
                  ]}
                >
                  {publicLinkConfig.followEnabled ? "Activado" : "Desactivado"}
                </AppText>
              </Pressable>
            </View>

            <View style={styles.linkSettingRow}>
              <View style={styles.linkSettingCopy}>
                <AppText style={styles.linkSettingLabel}>Aprobar inscripciones manualmente</AppText>
                <AppText style={styles.linkSettingHelper}>
                  {publicLinkConfig.manualApproval
                    ? "Aceptas o rechazas cada inscripcion por el link antes de que quede cargada."
                    : "Las inscripciones por el link se cargan directo, sin que las revises."}
                </AppText>
              </View>
              <Pressable
                disabled={linkSettingsSaving}
                onPress={() => handleTogglePublicLinkSetting("manualApproval")}
                style={[
                  styles.linkSettingSwitch,
                  publicLinkConfig.manualApproval ? styles.linkSettingSwitchOn : null,
                ]}
              >
                <AppText
                  style={[
                    styles.linkSettingSwitchText,
                    publicLinkConfig.manualApproval ? styles.linkSettingSwitchTextOn : null,
                  ]}
                >
                  {publicLinkConfig.manualApproval ? "Si" : "No"}
                </AppText>
              </Pressable>
            </View>
          </View>
        ) : null}

        {canManage && pendingRegistrationRequests.length ? (
          <View style={styles.requestsCard}>
            <AppText style={styles.requestsTitle}>Solicitudes de inscripcion</AppText>
            {pendingRegistrationRequests.map((request) => {
              const requesterHasProfile = Boolean(getRegisteredProfileForPlayer(request.requester));

              return (
              <Pressable
                disabled={!requesterHasProfile}
                key={request.id}
                onPress={() => handleOpenPlayerProfile(request.requester)}
                style={({ pressed }) => [
                  styles.requestRow,
                  pressed && requesterHasProfile ? styles.profilePressablePressed : null,
                ]}
              >
                {renderPlayerAvatar(request.requester, styles.requestPlayerAvatar)}
                <View style={styles.requestCopy}>
                  <AppText numberOfLines={1} style={styles.requestName}>
                    {formatPlayerShortName(request.requester)}
                    {request.partner ? ` / ${formatPlayerShortName(request.partner)}` : ""}
                  </AppText>
                  <AppText style={styles.requestMeta}>
                    {request.teamType === "pair" ? "Pareja fija" : "Individual"}
                    {requesterHasProfile ? " - Toca para ver perfil" : ""}
                  </AppText>
                  {request.registrationSource === "public_link" ? (
                    <View style={styles.registrationSourceTag}>
                      <Ionicons color="#4A78C0" name="link-outline" size={10} />
                      <AppText style={styles.registrationSourceTagText}>Inscripto via link</AppText>
                    </View>
                  ) : null}
                </View>
                <View style={styles.requestActions}>
                  <Pressable
                    disabled={saving}
                    onPress={(event) => {
                      event.stopPropagation?.();
                      handleRejectRegistrationRequest(request);
                    }}
                    style={({ pressed }) => [
                      styles.requestRejectButton,
                      pressed && !saving ? styles.smallActionButtonPressed : null,
                    ]}
                  >
                    <AppText style={styles.requestRejectText}>Rechazar</AppText>
                  </Pressable>
                  <Pressable
                    disabled={saving}
                    onPress={(event) => {
                      event.stopPropagation?.();
                      handleConfirmRegistrationRequest(request);
                    }}
                    style={({ pressed }) => [
                      styles.requestAcceptButton,
                      pressed && !saving ? styles.smallActionButtonPressed : null,
                    ]}
                  >
                    <AppText style={styles.requestAcceptText}>Aceptar</AppText>
                  </Pressable>
                </View>
              </Pressable>
              );
            })}
          </View>
        ) : null}

        <View style={styles.sectionHeaderRow}>
          <AppText style={styles.sectionTitle}>
            {isPairLeague ? "Parejas de la liga" : "Jugadores de la liga"}
          </AppText>
          <Pressable
            disabled={!canManage || saving}
            onPress={() => setGuestModalVisible(true)}
            style={({ pressed }) => [
              styles.inlineCreateButton,
              (!canManage || saving) ? styles.inlineCreateButtonDisabled : null,
              pressed ? styles.smallActionButtonPressed : null,
            ]}
          >
            <Ionicons color={colors.surface} name="person-add-outline" size={16} />
            <AppText style={styles.inlineCreateButtonText}>Crear Jugador</AppText>
          </Pressable>
        </View>

        {!loading ? (
          <Pressable
            onPress={scrollToCurrentParticipants}
            style={({ pressed }) => [
              styles.viewParticipantsButton,
              pressed ? styles.smallActionButtonPressed : null,
            ]}
          >
            <Ionicons color={leagueColors.primaryDark} name="arrow-down-circle-outline" size={14} />
            <AppText style={styles.viewParticipantsButtonText}>Ver participantes</AppText>
          </Pressable>
        ) : null}

        {loading ? (
          <View style={styles.loaderWrap}>
            <ActivityIndicator color={leagueColors.primaryDark} />
            <AppText style={styles.loaderText}>Cargando jugadores de la liga...</AppText>
          </View>
        ) : (
          <SectionList
            ref={sectionListRef}
            contentContainerStyle={styles.listContent}
            sections={playerListSections}
            stickySectionHeadersEnabled={false}
            ListHeaderComponent={
              <TextInput
                onChangeText={handleSearchQueryChange}
                placeholder={
                  replacementTargetId
                    ? "Buscar jugador registrado para reemplazar"
                    : "Buscar jugadores registrados"
                }
                placeholderTextColor={colors.muted}
                style={styles.searchInput}
                value={query}
              />
            }
            renderSectionHeader={({ section }) =>
              section.key === "search" ? (
                <View style={styles.searchSectionHeaderWrap}>
                  <View style={styles.searchSectionTitleRow}>
                    <AppText style={styles.searchSectionTitle}>{section.title}</AppText>
                    {isViewingParticipants ? (
                      <Pressable onPress={() => setIsViewingParticipants(false)}>
                        <AppText style={styles.searchSectionToggleText}>Mostrar</AppText>
                      </Pressable>
                    ) : null}
                  </View>
                  {!isViewingParticipants && section.data.length === 0 ? (
                    <View style={styles.placeholderCard}>
                      <AppText style={styles.placeholderText}>
                        No encontramos jugadores registrados con esa busqueda.
                      </AppText>
                    </View>
                  ) : null}
                </View>
              ) : (
                <View style={styles.currentSectionHeaderWrap}>
                  <AppText style={styles.listSectionTitle}>{section.title}</AppText>
                  {section.data.length === 0 ? (
                    <View style={styles.emptyCard}>
                      <AppText style={styles.emptyTitle}>
                        {isPairLeague
                          ? "Todavia no hay parejas cargadas"
                          : "Todavia no hay jugadores cargados"}
                      </AppText>
                      <AppText style={styles.emptyText}>
                        Puedes sumarlos desde usuarios registrados o crear jugadores manuales solo
                        para esta liga.
                      </AppText>
                    </View>
                  ) : null}
                </View>
              )
            }
            showsVerticalScrollIndicator={false}
          />
        )}
      </View>

      <Modal
        animationType="slide"
        onRequestClose={() => {
          setGuestModalVisible(false);
          setGuestName("");
          setGuestLastName("");
        }}
        transparent
        visible={guestModalVisible}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          style={styles.modalOverlay}
        >
          <Pressable
            onPress={() => {
              setGuestModalVisible(false);
              setGuestName("");
              setGuestLastName("");
            }}
            style={styles.modalBackdrop}
          />
          <View style={[styles.modalCard, { paddingBottom: spacing.xl + insets.bottom }]}>
            <AppText style={styles.modalTitle}>Crear jugador solo para esta liga</AppText>
            <AppText style={styles.modalText}>
              Este jugador no se registra en la app. Solo servira para identificar fixture y puntajes.
            </AppText>
            <TextInput
              autoFocus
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
            <View style={styles.modalActions}>
              <Pressable
                onPress={() => {
                  setGuestModalVisible(false);
                  setGuestName("");
                  setGuestLastName("");
                }}
                style={styles.secondaryButton}
              >
                <AppText style={styles.secondaryButtonText}>Cancelar</AppText>
              </Pressable>
              <Pressable onPress={handleCreateGuestPlayer} style={styles.primaryButton}>
                <AppText style={styles.primaryButtonText}>Agregar</AppText>
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      <Modal
        animationType="fade"
        onRequestClose={() => {
          setSidePickerVisible(false);
          setPendingRegisteredPlayer(null);
          setPendingGuestName("");
        }}
        transparent
        visible={sidePickerVisible}
      >
        <View style={styles.sidePickerOverlay}>
          <Pressable
            onPress={() => {
              setSidePickerVisible(false);
              setPendingRegisteredPlayer(null);
              setPendingGuestName("");
            }}
            style={styles.modalBackdrop}
          />
          <View
            style={[
              styles.sidePickerCard,
              { marginBottom: Math.max(insets.bottom, 0) },
            ]}
          >
            <AppText style={styles.modalTitle}>Tipo de jugador en esta liga</AppText>
            <AppText style={styles.modalText}>
              Selecciona si entra como Drive o Reves. En esta liga va a valer esta asignacion.
            </AppText>
            <View style={styles.sideButtonsRow}>
              <Pressable
                onPress={() => handleSelectLeagueSide("drive")}
                style={({ pressed }) => [
                  styles.sideOptionButton,
                  pressed ? styles.smallActionButtonPressed : null,
                ]}
              >
                <AppText style={styles.sideOptionButtonText}>Drive</AppText>
              </Pressable>
              <Pressable
                onPress={() => handleSelectLeagueSide("reves")}
                style={({ pressed }) => [
                  styles.sideOptionButton,
                  pressed ? styles.smallActionButtonPressed : null,
                ]}
              >
                <AppText style={styles.sideOptionButtonText}>Reves</AppText>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      <Modal
        animationType="fade"
        onRequestClose={() => {
          setPairPickerVisible(false);
          setPendingRegisteredPlayer(null);
          setPendingGuestName("");
        }}
        transparent
        visible={pairPickerVisible}
      >
        <View style={styles.modalOverlay}>
          <Pressable
            onPress={() => {
              setPairPickerVisible(false);
              setPendingRegisteredPlayer(null);
              setPendingGuestName("");
            }}
            style={styles.modalBackdrop}
          />
          <View style={[styles.modalCard, { paddingBottom: spacing.xl + insets.bottom }]}>
            <AppText style={styles.modalTitle}>Asignar a una pareja</AppText>
            <AppText style={styles.modalText}>
              Selecciona que pareja conforma. Si falta el companero, queda el espacio libre hasta
              agregarlo.
            </AppText>
            <ScrollView showsVerticalScrollIndicator={false} style={styles.pairPickerList}>
              {pairPickerGroups.map(renderPairPickerGroup)}
            </ScrollView>
          </View>
        </View>
      </Modal>

      <FeedbackModal
        message={feedback.message}
        onClose={() =>
          setFeedback((current) => ({
            ...current,
            visible: false,
          }))
        }
        title={feedback.title}
        tone={feedback.tone}
        visible={feedback.visible}
      />
      <BottomQuickActionsBar />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.background,
  },
  container: {
    flex: 1,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
  },
  backgroundOrbTop: {
    position: "absolute",
    top: -40,
    right: -30,
    width: 190,
    height: 190,
    borderRadius: 999,
    backgroundColor: "rgba(31,171,137,0.12)",
  },
  backgroundOrbBottom: {
    position: "absolute",
    left: -70,
    bottom: 110,
    width: 220,
    height: 220,
    borderRadius: 999,
    backgroundColor: "rgba(11,132,87,0.08)",
  },
  summaryText: {
    color: colors.text,
    fontSize: 12,
    fontFamily: "Inter_700Bold",
    textAlign: "center",
  },
  sideSummaryRow: {
    flexDirection: "row",
    gap: spacing.sm,
    justifyContent: "center",
    marginTop: 1,
  },
  sideSummaryText: {
    color: leagueColors.primaryDark,
    fontSize: 12,
    fontFamily: "Inter_800ExtraBold",
  },
  summaryStatus: {
    fontSize: 12,
    fontFamily: "Inter_700Bold",
    lineHeight: 15,
    marginTop: 4,
    textAlign: "center",
  },
  summaryStatusReady: {
    color: leagueColors.primaryDark,
  },
  summaryStatusPending: {
    color: "#8A5700",
  },
  warningCard: {
    backgroundColor: "#FFF8E8",
    borderColor: "#F2D89C",
    borderRadius: 18,
    borderWidth: 1,
    marginTop: spacing.sm,
    padding: spacing.md,
  },
  warningText: {
    color: "#8A5700",
    fontSize: 13,
    fontFamily: "Inter_700Bold",
    lineHeight: 18,
  },
  linkSettingsCard: {
    backgroundColor: colors.surface,
    borderColor: leagueColors.border,
    borderRadius: 18,
    borderWidth: 1,
    marginTop: spacing.sm,
    padding: spacing.md,
    shadowColor: leagueColors.shadow,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.08,
    shadowRadius: 14,
    elevation: 3,
  },
  linkSettingsTitle: {
    color: colors.text,
    fontSize: 15,
    fontFamily: "Inter_800ExtraBold",
    marginBottom: spacing.sm,
  },
  shareLinkButton: {
    alignItems: "center",
    backgroundColor: "#F0F7F4",
    borderColor: leagueColors.border,
    borderRadius: 16,
    borderWidth: 1,
    flexDirection: "row",
    gap: 8,
    justifyContent: "center",
    minHeight: 46,
    marginBottom: spacing.sm,
    paddingHorizontal: spacing.md,
  },
  shareLinkButtonPressed: {
    opacity: 0.7,
  },
  shareLinkButtonText: {
    color: leagueColors.primaryDark,
    fontSize: 13,
    fontFamily: "Inter_800ExtraBold",
  },
  linkSettingRow: {
    alignItems: "center",
    borderTopColor: leagueColors.border,
    borderTopWidth: 1,
    flexDirection: "row",
    gap: spacing.sm,
    paddingTop: spacing.sm,
    marginTop: spacing.sm,
  },
  linkSettingCopy: {
    flex: 1,
  },
  linkSettingLabel: {
    color: colors.text,
    fontSize: 13,
    fontFamily: "Inter_800ExtraBold",
  },
  linkSettingHelper: {
    color: colors.muted,
    fontSize: 11,
    fontFamily: "Inter_500Medium",
    lineHeight: 15,
    marginTop: 2,
  },
  linkSettingSwitch: {
    backgroundColor: "#F1F1F1",
    borderRadius: 999,
    minWidth: 78,
    paddingHorizontal: spacing.sm,
    paddingVertical: 8,
  },
  linkSettingSwitchOn: {
    backgroundColor: leagueColors.secondary,
  },
  linkSettingSwitchText: {
    color: colors.muted,
    fontSize: 12,
    fontFamily: "Inter_800ExtraBold",
    textAlign: "center",
  },
  linkSettingSwitchTextOn: {
    color: leagueColors.primaryDark,
  },
  requestsCard: {
    backgroundColor: "#F2FBF4",
    borderColor: "#BFE6C8",
    borderRadius: 16,
    borderWidth: 1,
    marginTop: spacing.sm,
    padding: spacing.sm,
  },
  requestsTitle: {
    color: leagueColors.primaryDark,
    fontSize: 13,
    fontFamily: "Inter_900Black",
    marginBottom: 8,
    textAlign: "center",
    textTransform: "uppercase",
  },
  requestRow: {
    alignItems: "center",
    backgroundColor: colors.surface,
    borderColor: leagueColors.border,
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: "row",
    gap: spacing.sm,
    marginBottom: 7,
    padding: 8,
  },
  requestCopy: {
    flex: 1,
  },
  requestPlayerAvatar: {
    marginRight: 2,
  },
  requestName: {
    color: colors.text,
    fontSize: 13,
    fontFamily: "Inter_900Black",
  },
  requestMeta: {
    color: colors.muted,
    fontSize: 11,
    fontFamily: "Inter_700Bold",
    marginTop: 2,
  },
  requestActions: {
    flexDirection: "row",
    gap: 6,
  },
  requestAcceptButton: {
    backgroundColor: leagueColors.primaryDark,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  requestRejectButton: {
    backgroundColor: "#F4F5F7",
    borderColor: leagueColors.border,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  requestAcceptText: {
    color: colors.surface,
    fontSize: 11,
    fontFamily: "Inter_900Black",
  },
  requestRejectText: {
    color: colors.muted,
    fontSize: 11,
    fontFamily: "Inter_900Black",
  },
  sectionHeaderRow: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: spacing.md,
  },
  sectionTitle: {
    color: colors.text,
    fontSize: 16,
    fontFamily: "Inter_800ExtraBold",
  },
  inlineCreateButton: {
    alignItems: "center",
    backgroundColor: leagueColors.primaryDark,
    borderRadius: 14,
    flexDirection: "row",
    minHeight: 36,
    paddingHorizontal: 12,
  },
  inlineCreateButtonDisabled: {
    opacity: 0.55,
  },
  inlineCreateButtonText: {
    color: colors.surface,
    fontSize: 12,
    fontFamily: "Inter_800ExtraBold",
    marginLeft: 6,
  },
  viewParticipantsButton: {
    alignItems: "center",
    alignSelf: "flex-start",
    backgroundColor: colors.surfaceAlt,
    borderColor: leagueColors.border,
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: "row",
    gap: 4,
    marginTop: spacing.xs,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  viewParticipantsButtonText: {
    color: leagueColors.primaryDark,
    fontSize: 11,
    fontFamily: "Inter_800ExtraBold",
  },
  loaderWrap: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: spacing.xl,
  },
  loaderText: {
    color: colors.muted,
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
    marginTop: spacing.sm,
  },
  listContent: {
    paddingBottom: BOTTOM_QUICK_ACTIONS_SPACE,
    paddingTop: spacing.sm,
  },
  searchInput: {
    backgroundColor: colors.surface,
    borderColor: leagueColors.border,
    borderRadius: 18,
    borderWidth: 1,
    color: colors.text,
    fontSize: 14,
    marginBottom: spacing.sm,
    minHeight: 42,
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
  },
  searchSectionTitle: {
    color: colors.muted,
    flex: 1,
    fontSize: 12,
    fontFamily: "Inter_800ExtraBold",
    marginBottom: 8,
    marginTop: 2,
    textAlign: "center",
    textTransform: "uppercase",
  },
  searchSectionTitleRow: {
    alignItems: "center",
    flexDirection: "row",
  },
  searchSectionToggleText: {
    color: leagueColors.primaryDark,
    fontSize: 12,
    fontFamily: "Inter_800ExtraBold",
    marginLeft: 8,
  },
  searchSectionHeaderWrap: {},
  currentSectionHeaderWrap: {},
  searchPlayerCard: {
    alignItems: "center",
    backgroundColor: colors.surface,
    borderColor: leagueColors.border,
    borderRadius: 14,
    borderWidth: 1,
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 4,
    paddingHorizontal: spacing.md,
    paddingVertical: 7,
  },
  searchPlayerProfileArea: {
    alignItems: "center",
    flex: 1,
    flexDirection: "row",
    minWidth: 0,
  },
  searchPlayerAvatar: {
    marginRight: spacing.sm,
  },
  searchPlayerCopy: {
    flex: 1,
    paddingRight: spacing.sm,
  },
  searchPlayerName: {
    color: colors.text,
    fontSize: 13,
    fontFamily: "Inter_800ExtraBold",
  },
  searchPlayerMeta: {
    color: colors.muted,
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
    marginTop: 2,
  },
  addPlayerButton: {
    alignItems: "center",
    backgroundColor: leagueColors.primary,
    borderRadius: 12,
    flexDirection: "row",
    minHeight: 28,
    paddingHorizontal: 9,
  },
  addPlayerButtonDisabled: {
    backgroundColor: "#A9C9BC",
  },
  addPlayerButtonText: {
    color: colors.surface,
    fontSize: 11,
    fontFamily: "Inter_800ExtraBold",
    marginLeft: 4,
  },
  listSectionTitle: {
    color: colors.muted,
    fontSize: 12,
    fontFamily: "Inter_800ExtraBold",
    marginBottom: spacing.xs,
    marginTop: 12,
    textAlign: "center",
    textTransform: "uppercase",
  },
  leaguePlayerCard: {
    backgroundColor: colors.surface,
    borderColor: leagueColors.border,
    borderRadius: 16,
    borderWidth: 1,
    marginBottom: 6,
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
  },
  leaguePlayerHeader: {
    alignItems: "flex-start",
    flexDirection: "row",
    justifyContent: "space-between",
  },
  playerIdentity: {
    alignItems: "center",
    flex: 1,
    flexDirection: "row",
    paddingRight: spacing.sm,
  },
  leaguePlayerAvatar: {
    marginRight: spacing.sm,
  },
  profilePressablePressed: {
    opacity: 0.9,
  },
  playerTypeDot: {
    backgroundColor: leagueColors.primaryDark,
    borderRadius: 999,
    height: 12,
    marginRight: spacing.sm,
    width: 12,
  },
  playerTypeDotGuest: {
    backgroundColor: "#B87407",
  },
  playerCopy: {
    flex: 1,
  },
  playerName: {
    color: colors.text,
    fontSize: 14,
    fontFamily: "Inter_800ExtraBold",
  },
  playerMeta: {
    color: colors.muted,
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
    marginTop: 2,
  },
  playerActions: {
    flexDirection: "row",
    gap: 4,
  },
  smallActionButton: {
    alignItems: "center",
    backgroundColor: "#EDF7F2",
    borderColor: "#C9E5D8",
    borderRadius: 10,
    borderWidth: 1,
    height: 28,
    justifyContent: "center",
    width: 28,
  },
  smallActionButtonPrimary: {
    backgroundColor: leagueColors.primaryDark,
    borderColor: leagueColors.primaryDark,
  },
  smallActionButtonDanger: {
    backgroundColor: "#FFF1F1",
    borderColor: "#F2C4C4",
  },
  smallActionButtonPressed: {
    opacity: 0.9,
  },
  playerBadgesRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 4,
    marginTop: 6,
  },
  playerBadge: {
    backgroundColor: "#EDF7F2",
    borderColor: "#C9E5D8",
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  playerBadgeText: {
    color: leagueColors.primaryDark,
    fontSize: 11,
    fontFamily: "Inter_800ExtraBold",
  },
  playerBadgeSecondary: {
    backgroundColor: "#FFF4E7",
    borderColor: "#E8C58E",
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  playerBadgeSecondaryText: {
    color: "#8A5A2B",
    fontSize: 11,
    fontFamily: "Inter_800ExtraBold",
  },
  playerLocation: {
    color: colors.muted,
    fontSize: 11,
    marginTop: 4,
  },
  playerAvatar: {
    backgroundColor: colors.surfaceAlt,
    borderColor: leagueColors.border,
    borderRadius: 999,
    borderWidth: 1,
    height: 28,
    width: 28,
  },
  playerAvatarFallback: {
    alignItems: "center",
    backgroundColor: "#E5E7EB",
    borderRadius: 999,
    height: 28,
    justifyContent: "center",
    width: 28,
  },
  pairCard: {
    backgroundColor: colors.surface,
    borderColor: leagueColors.border,
    borderRadius: 16,
    borderWidth: 1,
    marginBottom: 6,
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
  },
  pairCardHeader: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 6,
  },
  pairCardTitle: {
    color: colors.text,
    fontSize: 14,
    fontFamily: "Inter_900Black",
  },
  pairCardStatus: {
    color: leagueColors.primaryDark,
    fontSize: 12,
    fontFamily: "Inter_800ExtraBold",
  },
  pairSlotRow: {
    alignItems: "center",
    backgroundColor: "#F7FBF9",
    borderColor: leagueColors.border,
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: "row",
    gap: spacing.xs,
    marginTop: 5,
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
  },
  pairPlayerAvatar: {
    marginRight: 2,
  },
  freeSlotAvatar: {
    alignItems: "center",
    backgroundColor: "#EEF6F2",
    borderColor: leagueColors.border,
    borderRadius: 999,
    borderWidth: 1,
    height: 28,
    justifyContent: "center",
    marginRight: 2,
    width: 28,
  },
  freePairSlotButton: {
    borderColor: leagueColors.primaryLight,
  },
  freePairSlotButtonDisabled: {
    backgroundColor: "#FFF1F1",
    borderColor: "#F2C4C4",
    opacity: 0.75,
  },
  pairSlotNumber: {
    color: leagueColors.primaryDark,
    fontSize: 12,
    fontFamily: "Inter_900Black",
    width: 16,
  },
  pairSlotCopy: {
    flex: 1,
  },
  freeSlotTitle: {
    color: colors.muted,
    fontSize: 14,
    fontFamily: "Inter_800ExtraBold",
  },
  collapsedPairPlayers: {
    gap: 4,
    marginTop: 2,
  },
  collapsedPairPlayer: {
    alignItems: "center",
    flexDirection: "row",
  },
  collapsedPlayerAvatar: {
    height: 22,
    marginRight: spacing.xs,
    width: 22,
  },
  collapsedPairPlayerName: {
    color: colors.text,
    flex: 1,
    fontSize: 13,
    fontFamily: "Inter_800ExtraBold",
  },
  collapsedPairEmpty: {
    color: colors.muted,
    fontSize: 12,
    fontFamily: "Inter_700Bold",
  },
  replacementHint: {
    color: leagueColors.primaryDark,
    fontSize: 11,
    fontFamily: "Inter_700Bold",
    lineHeight: 15,
    marginTop: 4,
  },
  emptyCard: {
    alignItems: "center",
    backgroundColor: colors.surface,
    borderColor: leagueColors.border,
    borderRadius: 20,
    borderWidth: 1,
    marginTop: spacing.md,
    padding: spacing.lg,
  },
  emptyTitle: {
    color: colors.text,
    fontSize: 18,
    fontFamily: "Inter_800ExtraBold",
    textAlign: "center",
  },
  emptyText: {
    color: colors.muted,
    fontSize: 14,
    lineHeight: 20,
    marginTop: spacing.sm,
    textAlign: "center",
  },
  placeholderCard: {
    backgroundColor: "#F7FBF9",
    borderColor: leagueColors.border,
    borderRadius: 18,
    borderWidth: 1,
    marginBottom: spacing.sm,
    padding: spacing.md,
  },
  placeholderText: {
    color: colors.muted,
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
    lineHeight: 18,
  },
  modalOverlay: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: "flex-end",
  },
  sidePickerOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.lg,
  },
  modalBackdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: colors.overlay,
  },
  modalCard: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    maxHeight: "88%",
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.xl,
  },
  sidePickerCard: {
    backgroundColor: colors.surface,
    borderColor: leagueColors.border,
    borderRadius: 24,
    borderWidth: 1,
    padding: spacing.lg,
    width: "100%",
  },
  modalTitle: {
    color: colors.text,
    fontSize: 20,
    fontFamily: "Inter_800ExtraBold",
  },
  modalText: {
    color: colors.muted,
    fontSize: 14,
    lineHeight: 20,
    marginTop: spacing.sm,
  },
  modalInput: {
    backgroundColor: colors.surface,
    borderColor: leagueColors.border,
    borderRadius: 18,
    borderWidth: 1,
    color: colors.text,
    fontSize: 14,
    marginTop: spacing.md,
    minHeight: 48,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
  },
  modalActions: {
    flexDirection: "row",
    gap: spacing.sm,
    marginTop: spacing.lg,
  },
  sideButtonsRow: {
    flexDirection: "row",
    gap: spacing.sm,
    marginTop: spacing.lg,
  },
  sideOptionButton: {
    alignItems: "center",
    backgroundColor: leagueColors.primary,
    borderRadius: 16,
    flex: 1,
    justifyContent: "center",
    minHeight: 46,
  },
  sideOptionButtonText: {
    color: colors.surface,
    fontSize: 15,
    fontFamily: "Inter_800ExtraBold",
  },
  pairPickerGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.xs,
    marginTop: spacing.lg,
  },
  pairPickerList: {
    marginTop: spacing.lg,
  },
  pairPickerCard: {
    marginBottom: spacing.sm,
  },
  assignPairButton: {
    alignItems: "center",
    backgroundColor: leagueColors.primary,
    borderRadius: 12,
    justifyContent: "center",
    minHeight: 32,
    paddingHorizontal: 10,
  },
  assignPairButtonDisabled: {
    backgroundColor: "#A9C9BC",
  },
  assignPairButtonText: {
    color: colors.surface,
    fontSize: 11,
    fontFamily: "Inter_900Black",
  },
  pairPickerButton: {
    alignItems: "center",
    backgroundColor: leagueColors.primary,
    borderRadius: 14,
    justifyContent: "center",
    minHeight: 46,
    minWidth: "30%",
    paddingHorizontal: spacing.sm,
  },
  pairPickerButtonDisabled: {
    backgroundColor: "#A9C9BC",
  },
  pairPickerButtonText: {
    color: colors.surface,
    fontSize: 13,
    fontFamily: "Inter_800ExtraBold",
  },
  pairPickerButtonMeta: {
    color: "rgba(255,255,255,0.82)",
    fontSize: 11,
    fontFamily: "Inter_800ExtraBold",
    marginTop: 2,
  },
  secondaryButton: {
    alignItems: "center",
    backgroundColor: colors.surfaceAlt,
    borderColor: leagueColors.border,
    borderRadius: 16,
    borderWidth: 1,
    flex: 1,
    justifyContent: "center",
    minHeight: 46,
  },
  secondaryButtonText: {
    color: colors.text,
    fontSize: 15,
    fontFamily: "Inter_800ExtraBold",
  },
  primaryButton: {
    alignItems: "center",
    backgroundColor: leagueColors.primary,
    borderRadius: 16,
    flex: 1,
    justifyContent: "center",
    minHeight: 46,
  },
  primaryButtonText: {
    color: colors.surface,
    fontSize: 15,
    fontFamily: "Inter_800ExtraBold",
  },
});

