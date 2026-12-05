import { Image, Pressable, StyleSheet, View } from "react-native";
import AppText from "./AppText";
import { Ionicons } from "@expo/vector-icons";

import { colors, leagueColors, spacing } from "../config/theme";
import LeagueSuspensionNotice from "./LeagueSuspensionNotice";
import { DAY_LABELS, getActiveLeagueSuspensionNotice } from "../services/leaguesService";

const FAVORITE_COLOR = "#1FAB89";
const COMPLEX_NAME_COLORS = ["#24A8D8", "#5B63C8", "#B965B8"];

function buildScheduleSummary(league) {
  const timeSlots = Array.isArray(league?.scheduleConfig?.timeSlots)
    ? league.scheduleConfig.timeSlots.filter(Boolean)
    : [];
  const dayLabel = DAY_LABELS[league?.scheduleConfig?.dayKey] || "";

  if (!timeSlots.length) {
    return dayLabel ? `${dayLabel} - Horario a definir` : "Horario a definir";
  }

  const timeLabel = timeSlots.join(" · ");
  return dayLabel ? `${dayLabel} - ${timeLabel}` : timeLabel;
}

function isPairLeagueComplete(league) {
  const players = Array.isArray(league?.players) ? league.players : [];
  const minimumPairs = Math.max(
    0,
    Number.parseInt(String(league?.fixtureConfig?.minPlayersCount ?? "0"), 10) || 0
  );
  const numberedPlayers = players.filter((player) => Number(player?.pairNumber) > 0);

  if (!minimumPairs) {
    return players.length > 0;
  }

  if (!numberedPlayers.length) {
    return Math.floor(players.length / 2) >= minimumPairs;
  }

  const completePairsCount = numberedPlayers.reduce((groups, player) => {
    const pairNumber = Number(player?.pairNumber) || 0;

    if (!pairNumber) {
      return groups;
    }

    const currentCount = groups.get(pairNumber) || 0;
    groups.set(pairNumber, currentCount + 1);

    return groups;
  }, new Map());

  return (
    Array.from(completePairsCount.values()).filter((count) => count >= 2).length >=
    minimumPairs
  );
}

function isLeagueRosterComplete(league) {
  const players = Array.isArray(league?.players) ? league.players : [];
  const minimumPlayers = Math.max(
    0,
    Number.parseInt(String(league?.fixtureConfig?.minPlayersCount ?? "0"), 10) || 0
  );

  if (league?.teamType === "pair") {
    return isPairLeagueComplete(league);
  }

  if (!minimumPlayers) {
    return players.length > 0;
  }

  return players.length >= minimumPlayers;
}

function buildProgressStatus(league) {
  const rounds = Array.isArray(league?.fixture?.rounds) ? league.fixture.rounds : [];
  const matches = rounds.flatMap((round) => (Array.isArray(round?.matches) ? round.matches : []));
  const playableMatches = matches.filter(
    (match) => match?.teamA?.id !== "__bye__" && match?.teamB?.id !== "__bye__"
  );
  const completedMatches = playableMatches.filter((match) => Boolean(match?.result?.winner)).length;

  if (playableMatches.length && completedMatches === playableMatches.length) {
    return {
      accent: "#9F2F2A",
      border: "#F2B8B2",
      label: "Finalizada",
      tint: "#FFE3E0",
    };
  }

  if (playableMatches.length > 0) {
    return {
      accent: "#295400",
      border: "#A6D831",
      label: "En curso",
      tint: "#D9FF63",
    };
  }

  if (isLeagueRosterComplete(league)) {
    return {
      accent: "#295400",
      border: "#A6D831",
      label: "Por iniciar",
      tint: "#D9FF63",
    };
  }

  return {
    accent: "#087A5A",
    border: "#35D6A3",
    icon: "person-add-outline",
    label: "Disponible",
    tint: "#E6FFF6",
  };
}

function shouldShowSexMeta(category = "", sex = "") {
  const categoryText = String(category || "").trim().toLowerCase();
  const sexText = String(sex || "").trim().toLowerCase();

  if (sexText === "femenino") {
    return !categoryText.includes("damas") && !categoryText.includes("femenino");
  }

  if (sexText === "masculino") {
    return (
      !categoryText.includes("caballeros") &&
      !categoryText.includes(" cab") &&
      !categoryText.endsWith("cab") &&
      !categoryText.includes("masculino")
    );
  }

  if (sexText === "mixto") {
    return !categoryText.includes("mixta") && !categoryText.includes("mixto");
  }

  return Boolean(sexText);
}

function getStableColorIndex(value = "") {
  const text = String(value || "").trim().toLowerCase();

  if (!text) {
    return 0;
  }

  return text.split("").reduce((total, character) => total + character.charCodeAt(0), 0);
}

export default function LeagueCard({
  league,
  complexColor,
  onDelete,
  onDetails,
  onToggleFavorite,
  hideFavoriteAction = false,
  managementActions = [],
  showProgressStatus = false,
}) {
  const scheduleSummary = buildScheduleSummary(league);
  const progressStatus = showProgressStatus ? buildProgressStatus(league) : null;
  const showComingSoonNote = progressStatus?.label === "Disponible";
  const suspensionNotice = getActiveLeagueSuspensionNotice(league);
  const showSex = shouldShowSexMeta(league?.categoria, league?.sexo);
  const complexNameColor =
    complexColor ||
    COMPLEX_NAME_COLORS[
      getStableColorIndex(league?.complejoNombre) % COMPLEX_NAME_COLORS.length
    ];
  const categoryLine = [league?.categoria, showSex ? league?.sexo : ""].filter(Boolean).join(" · ");
  const complexName = league?.complejoNombre || "";
  const organizerLogoUrl =
    league?.organizerLogoUrl ||
    league?.organizerLogoURL ||
    league?.complejo?.organizerLogoUrl ||
    league?.complejo?.organizerLogoURL ||
    "";

  const teamTypeLabel = league?.teamType === "individual" ? "Individual" : "Pareja fija";
  const teamTypeIcon = league?.teamType === "individual" ? "person-outline" : "people-outline";
  const CardContainer = onDetails ? Pressable : View;
  const cardContainerProps = onDetails
    ? {
        onPress: onDetails,
        style: ({ pressed }) => [styles.card, pressed ? styles.cardPressed : null],
      }
    : {
        style: styles.card,
      };

  return (
    <CardContainer {...cardContainerProps}>
      <View style={styles.headerRow}>
        {organizerLogoUrl ? (
          <Image
            resizeMode="cover"
            source={{ uri: organizerLogoUrl }}
            style={styles.organizerLogo}
          />
        ) : (
          <View style={styles.organizerLogoPlaceholder}>
            <Ionicons color={leagueColors.primaryDark} name="shield-checkmark-outline" size={16} />
          </View>
        )}
        {complexName ? (
          <AppText numberOfLines={1} style={[styles.venueText, { color: complexNameColor }]}>
            {complexName}
          </AppText>
        ) : null}
        <View style={styles.headerSpacer} />
        <View style={styles.actionsRow}>
          {!hideFavoriteAction ? (
            <Pressable
              onPress={onToggleFavorite}
              style={({ pressed }) => [
                styles.favoriteButton,
                pressed && styles.favoriteButtonPressed,
              ]}
            >
              <Ionicons
                color={FAVORITE_COLOR}
                name={league?.esMiLiga ? "star" : "star-outline"}
                size={18}
              />
            </Pressable>
          ) : null}
          {onDelete ? (
            <Pressable
              onPress={onDelete}
              style={({ pressed }) => [styles.deleteButton, pressed && styles.favoriteButtonPressed]}
            >
              <Ionicons color={colors.danger} name="trash-outline" size={17} />
            </Pressable>
          ) : null}
          {onDetails ? (
            <Pressable
              onPress={onDetails}
              style={({ pressed }) => [styles.detailsButton, pressed && styles.favoriteButtonPressed]}
            >
              <Ionicons color={leagueColors.primaryDark} name="chevron-forward" size={18} />
            </Pressable>
          ) : null}
        </View>
      </View>

      <AppText style={styles.eyebrow}>LIGA</AppText>
      <AppText numberOfLines={2} style={styles.name}>
        {league?.nombre || "Liga"}
      </AppText>

      <View style={styles.metaRow}>
        {categoryLine ? (
          <AppText numberOfLines={1} style={styles.metaCategoryText}>
            {categoryLine}
          </AppText>
        ) : (
          <View />
        )}
        <View style={styles.metaItem}>
          <Ionicons color={leagueColors.primaryDark} name="calendar-outline" size={13} />
          <AppText numberOfLines={1} style={styles.metaItemText}>
            {scheduleSummary}
          </AppText>
        </View>
      </View>

      <View style={styles.metaRow}>
        <View style={styles.metaItem}>
          <Ionicons color={leagueColors.primaryDark} name={teamTypeIcon} size={13} />
          <AppText numberOfLines={1} style={styles.metaItemText}>
            {teamTypeLabel}
          </AppText>
        </View>
        {Number.isFinite(league?.distanceKm) ? (
          <View style={styles.metaItem}>
            <Ionicons color={leagueColors.primaryDark} name="location-outline" size={13} />
            <AppText numberOfLines={1} style={styles.metaItemText}>
              A {league.distanceKm.toFixed(1)} km
            </AppText>
          </View>
        ) : null}
      </View>

      <LeagueSuspensionNotice compact notice={suspensionNotice} />

      {progressStatus || managementActions.length > 0 ? (
        <View style={styles.cardFooterRow}>
          {progressStatus ? (
            <View
              style={[
                styles.statusPill,
                {
                  backgroundColor: progressStatus.tint,
                  borderColor: progressStatus.border,
                },
              ]}
            >
              {progressStatus.icon ? (
                <Ionicons color={progressStatus.accent} name={progressStatus.icon} size={13} />
              ) : null}
              <AppText style={[styles.statusPillText, { color: progressStatus.accent }]}>
                {progressStatus.label}
              </AppText>
            </View>
          ) : (
            <View style={styles.footerSpacer} />
          )}
          {showComingSoonNote ? (
            <AppText numberOfLines={2} style={styles.comingSoonNote}>
              COMIENZA{"\n"}PRONTO
            </AppText>
          ) : (
            <View style={styles.footerMiddleSpacer} />
          )}
          {managementActions.map((action) => (
            <Pressable
              disabled={action.disabled}
              key={action.key}
              onPress={action.onPress}
              style={({ pressed }) => [
                styles.managementActionButton,
                action.tone === "primary" ? styles.managementActionButtonPrimary : null,
                action.disabled ? styles.managementActionButtonDisabled : null,
                action.tone === "pending" ? styles.managementActionButtonPending : null,
                action.tone === "success" ? styles.managementActionButtonSuccess : null,
                action.tone === "warning" ? styles.managementActionButtonWarning : null,
                pressed && !action.disabled ? styles.favoriteButtonPressed : null,
              ]}
            >
              <Ionicons
                color={
                  action.tone === "primary"
                    ? action.disabled
                      ? colors.muted
                      : colors.surface
                    : action.tone === "pending"
                      ? "#1E5F86"
                      : action.tone === "success"
                        ? "#1E6B45"
                        : action.tone === "warning"
                          ? "#C65D00"
                          : action.disabled
                            ? colors.muted
                            : leagueColors.primaryDark
                }
                name={action.icon}
                size={14}
              />
              <AppText
                style={[
                  styles.managementActionText,
                  action.tone === "primary" ? styles.managementActionTextPrimary : null,
                  action.disabled ? styles.managementActionTextDisabled : null,
                  action.tone === "pending" ? styles.managementActionTextPending : null,
                  action.tone === "success" ? styles.managementActionTextSuccess : null,
                  action.tone === "warning" ? styles.managementActionTextWarning : null,
                ]}
              >
                {action.label}
              </AppText>
            </Pressable>
          ))}
        </View>
      ) : null}
    </CardContainer>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderColor: leagueColors.border,
    borderRadius: 18,
    borderWidth: 1,
    gap: 6,
    marginBottom: 6,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    shadowColor: leagueColors.shadow,
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.08,
    shadowRadius: 16,
    elevation: 3,
  },
  cardPressed: {
    opacity: 0.96,
    transform: [{ scale: 0.995 }],
  },
  statusPill: {
    alignItems: "center",
    borderRadius: 999,
    borderWidth: 1,
    flexDirection: "row",
    gap: 5,
    justifyContent: "center",
    minHeight: 34,
    minWidth: 118,
    paddingHorizontal: spacing.sm,
  },
  statusPillText: {
    fontSize: 10,
    fontFamily: "Inter_900Black",
    textTransform: "uppercase",
  },
  headerRow: {
    alignItems: "center",
    columnGap: 8,
    flexDirection: "row",
    minHeight: 34,
  },
  organizerLogoPlaceholder: {
    alignItems: "center",
    backgroundColor: leagueColors.secondary,
    borderColor: leagueColors.border,
    borderRadius: 10,
    borderWidth: 1,
    height: 34,
    justifyContent: "center",
    width: 34,
  },
  organizerLogo: {
    borderColor: leagueColors.border,
    borderRadius: 10,
    borderWidth: 1,
    height: 34,
    resizeMode: "cover",
    width: 34,
  },
  venueText: {
    flexShrink: 1,
    fontFamily: "Inter_700Bold",
    fontSize: 13,
  },
  headerSpacer: {
    flex: 1,
  },
  eyebrow: {
    color: leagueColors.primaryDark,
    fontFamily: "Inter_900Black",
    fontSize: 10,
    letterSpacing: 0,
    lineHeight: 12,
    marginTop: 6,
  },
  name: {
    color: leagueColors.primaryLight,
    flexShrink: 1,
    fontFamily: "Inter_800ExtraBold",
    fontSize: 18,
    letterSpacing: 0.2,
    lineHeight: 22,
    textAlign: "left",
  },
  actionsRow: {
    alignItems: "center",
    columnGap: 4,
    flexDirection: "row",
  },
  favoriteButton: {
    alignItems: "center",
    backgroundColor: "#EAF8F3",
    borderColor: "#B8E3D2",
    borderRadius: 10,
    borderWidth: 1,
    height: 26,
    justifyContent: "center",
    width: 26,
  },
  deleteButton: {
    alignItems: "center",
    backgroundColor: "#FFF1F1",
    borderColor: "#F2C4C4",
    borderRadius: 10,
    borderWidth: 1,
    height: 26,
    justifyContent: "center",
    width: 26,
  },
  detailsButton: {
    alignItems: "center",
    backgroundColor: "#EDF7F2",
    borderColor: "#C9E5D8",
    borderRadius: 10,
    borderWidth: 1,
    height: 26,
    justifyContent: "center",
    width: 26,
  },
  favoriteButtonPressed: {
    opacity: 0.9,
  },
  metaRow: {
    alignItems: "center",
    flexDirection: "row",
    gap: spacing.sm,
    justifyContent: "space-between",
    marginTop: 4,
  },
  metaCategoryText: {
    color: leagueColors.primaryDark,
    flexShrink: 1,
    fontFamily: "Inter_700Bold",
    fontSize: 12,
  },
  metaItem: {
    alignItems: "center",
    columnGap: 5,
    flexDirection: "row",
    flexShrink: 1,
  },
  metaItemText: {
    color: colors.muted,
    flexShrink: 1,
    fontFamily: "Inter_700Bold",
    fontSize: 12,
  },
  cardFooterRow: {
    alignItems: "center",
    flexDirection: "row",
    gap: spacing.xs,
    justifyContent: "space-between",
    marginTop: spacing.sm,
  },
  footerSpacer: {
    minWidth: 118,
  },
  footerMiddleSpacer: {
    flex: 1,
  },
  comingSoonNote: {
    color: "#FF7A00",
    flex: 1,
    fontSize: 9,
    fontFamily: "Inter_900Black",
    lineHeight: 10,
    textAlign: "center",
    textTransform: "uppercase",
  },
  managementActionButton: {
    alignItems: "center",
    backgroundColor: "#EDF7F2",
    borderColor: "#C9E5D8",
    borderRadius: 14,
    borderWidth: 1,
    flexDirection: "row",
    justifyContent: "center",
    minHeight: 34,
    minWidth: 118,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  managementActionButtonPrimary: {
    backgroundColor: leagueColors.primaryDark,
    borderColor: leagueColors.primaryDark,
  },
  managementActionButtonDisabled: {
    backgroundColor: "#F4F5F7",
    borderColor: leagueColors.border,
  },
  managementActionButtonPending: {
    backgroundColor: "#E5F4FF",
    borderColor: "#8CCAF0",
  },
  managementActionButtonSuccess: {
    backgroundColor: "#E5F7EE",
    borderColor: "#91D7B2",
  },
  managementActionButtonWarning: {
    backgroundColor: "#FFF0D9",
    borderColor: "#FFC46B",
  },
  managementActionText: {
    color: leagueColors.primaryDark,
    fontSize: 12,
    fontFamily: "Inter_800ExtraBold",
    marginLeft: 6,
  },
  managementActionTextPrimary: {
    color: colors.surface,
  },
  managementActionTextDisabled: {
    color: colors.muted,
  },
  managementActionTextPending: {
    color: "#1E5F86",
  },
  managementActionTextSuccess: {
    color: "#1E6B45",
  },
  managementActionTextWarning: {
    color: "#C65D00",
  },
});
