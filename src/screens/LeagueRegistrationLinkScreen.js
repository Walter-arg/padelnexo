import { useCallback, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Pressable,
  ScrollView,
  Share as NativeShare,
  StyleSheet,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect } from "@react-navigation/native";
import { SafeAreaView } from "react-native-safe-area-context";

import AppText from "../components/AppText";
import FeedbackModal from "../components/FeedbackModal";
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
  updateLeaguePlayers,
  updateLeaguePublicLinkConfig,
  updateLeagueRegistrationRequestStatus,
} from "../services/leaguesService";
import { listPlayers } from "../services/playersService";
import { buildLeagueShareMessage } from "../utils/leagueShareMessage";
import { formatPlayerShortName } from "../utils/playerDisplayName";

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

function normalizeText(value = "") {
  return String(value).trim().toLowerCase();
}

export default function LeagueRegistrationLinkScreen({ navigation, route }) {
  const { userData } = useAuth();
  const leagueId = route?.params?.leagueId || "";
  const fallbackLeagueName = route?.params?.leagueName || "Liga";

  const [league, setLeague] = useState(null);
  const [registeredPlayers, setRegisteredPlayers] = useState([]);
  const [registrationRequests, setRegistrationRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [linkSettingsSaving, setLinkSettingsSaving] = useState(false);
  const [feedback, setFeedback] = useState({ visible: false, title: "", message: "", tone: "default" });

  useFocusEffect(
    useCallback(() => {
      let isMounted = true;

      const loadData = async () => {
        try {
          setLoading(true);
          const [leagueData, appPlayers, requests] = await Promise.all([
            getLeagueById(leagueId),
            listPlayers(),
            listLeagueRegistrationRequests(leagueId),
          ]);

          if (!isMounted) return;

          setLeague(leagueData);
          setRegisteredPlayers(appPlayers);
          setRegistrationRequests(requests);
        } catch (error) {
          if (isMounted) {
            setFeedback({
              visible: true,
              title: "No pudimos cargar la informacion",
              message: error?.message || "Intenta nuevamente en unos instantes.",
              tone: "danger",
            });
          }
        } finally {
          if (isMounted) setLoading(false);
        }
      };

      loadData();

      return () => {
        isMounted = false;
      };
    }, [leagueId])
  );

  const showFeedback = (title, message, tone = "default") => {
    setFeedback({ visible: true, title, message, tone });
  };

  const canManage = league ? canManageLeague(league, userData) : false;
  const isPairLeague = league?.teamType === "pair";
  const leaguePlayers = league?.players || [];
  const pendingRegistrationRequests = registrationRequests.filter(
    (request) => request.status === "pending"
  );

  const registeredPlayersById = registeredPlayers.reduce((accumulator, player) => {
    if (player?.id) {
      accumulator[normalizeText(player.id)] = player;
    }
    return accumulator;
  }, {});

  const getRegisteredProfileForPlayer = (player = {}) => {
    const playerKey = normalizeText(player.linkedUserId || player.id || "");
    return playerKey ? registeredPlayersById[playerKey] || null : null;
  };

  const handleOpenPlayerProfile = (player = {}) => {
    const registeredProfile = getRegisteredProfileForPlayer(player);
    if (!registeredProfile) return;

    navigation.navigate("PlayerDetail", {
      player: registeredProfile,
      playerId: registeredProfile.id,
      leagueId: league?.id || "",
      leagueName: league?.nombre || fallbackLeagueName || "",
      isLeagueMember: isLeagueParticipant(league, { uid: registeredProfile.id }),
    });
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
    if (!league || saving) return;

    const nextPairNumber = isPairLeague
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
  const leagueRegistrationUrl = league?.id ? `https://www.padelnexo.com.ar/liga/${league.id}` : "";

  const handleTogglePublicLinkSetting = async (key) => {
    if (!league || linkSettingsSaving) return;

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
    if (!league) return;

    try {
      await NativeShare.share({ message: buildLeagueShareMessage(league, leagueRegistrationUrl) });
    } catch (error) {
      // El usuario cerro el panel de compartir; no hace falta avisar nada.
    }
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <SectionHeader onBack={() => navigation.goBack()} subtitle="Inscripcion online" />
      <View style={styles.backgroundOrbTop} />
      <View style={styles.backgroundOrbBottom} />

      <ScrollView
        contentContainerStyle={styles.container}
        showsVerticalScrollIndicator={false}
        style={styles.scrollView}
      >
        {loading ? (
          <View style={styles.loadingWrap}>
            <ActivityIndicator color={leagueColors.primaryDark} size="small" />
          </View>
        ) : !canManage ? (
          <View style={styles.warningCard}>
            <AppText style={styles.warningText}>
              Solo el organizador creador o un administrador puede gestionar el link de esta liga.
            </AppText>
          </View>
        ) : (
          <>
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

            <AppText style={styles.requestsSectionTitle}>
              Solicitudes de inscripcion{pendingRegistrationRequests.length ? ` (${pendingRegistrationRequests.length})` : ""}
            </AppText>

            {pendingRegistrationRequests.length ? (
              <View style={styles.requestsCard}>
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
            ) : (
              <View style={styles.emptyRequestsCard}>
                <AppText style={styles.emptyRequestsText}>
                  No hay solicitudes de inscripcion pendientes.
                </AppText>
              </View>
            )}
          </>
        )}
      </ScrollView>

      <FeedbackModal
        message={feedback.message}
        onClose={() => setFeedback((current) => ({ ...current, visible: false }))}
        title={feedback.title}
        tone={feedback.tone}
        visible={feedback.visible}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.background,
  },
  scrollView: {
    flex: 1,
  },
  container: {
    flexGrow: 1,
    paddingBottom: spacing.xl,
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
    backgroundColor: "rgba(14, 155, 138, 0.12)",
  },
  backgroundOrbBottom: {
    position: "absolute",
    left: -70,
    bottom: 110,
    width: 220,
    height: 220,
    borderRadius: 999,
    backgroundColor: "rgba(14, 155, 138, 0.08)",
  },
  loadingWrap: {
    alignItems: "center",
    paddingTop: spacing.xl,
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
  requestsSectionTitle: {
    color: colors.text,
    fontSize: 14,
    fontFamily: "Inter_800ExtraBold",
    marginTop: spacing.lg,
    marginBottom: spacing.xs,
  },
  requestsCard: {
    backgroundColor: "#F2FBF4",
    borderColor: "#BFE6C8",
    borderRadius: 16,
    borderWidth: 1,
    padding: spacing.sm,
  },
  emptyRequestsCard: {
    backgroundColor: colors.surface,
    borderColor: leagueColors.border,
    borderRadius: 16,
    borderWidth: 1,
    padding: spacing.md,
  },
  emptyRequestsText: {
    color: colors.muted,
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
    textAlign: "center",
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
  registrationSourceTag: {
    alignItems: "center",
    alignSelf: "flex-start",
    backgroundColor: "#EBF2FF",
    borderColor: "#A8C6F0",
    borderRadius: 999,
    borderWidth: 1,
    flexDirection: "row",
    gap: 4,
    marginTop: spacing.xs,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  registrationSourceTagText: {
    color: "#4A78C0",
    fontSize: 10,
    fontFamily: "Inter_800ExtraBold",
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
  profilePressablePressed: {
    opacity: 0.9,
  },
  smallActionButtonPressed: {
    opacity: 0.9,
  },
  playerAvatar: {
    borderRadius: 999,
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
});
