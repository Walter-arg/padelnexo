import { Image, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import AppText from "./AppText";
import { colors, leagueColors, spacing } from "../config/theme";
import LeagueSuspensionNotice from "./LeagueSuspensionNotice";
import { DAY_LABELS, getActiveLeagueSuspensionNotice } from "../services/leaguesService";

function buildScheduleSummary(league = {}) {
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

export default function LeagueHeaderCard({
  actions = null,
  category = "",
  children = null,
  complexName = "",
  league = null,
  organizerLogoUrl = "",
  sex = "",
  subtitle = "",
  title = "Liga",
  teamType = "",
}) {
  const categoryText = String(category || "").trim();
  const showSex = shouldShowSexMeta(categoryText, sex);
  const metaCategory = [categoryText, showSex ? sex : ""].filter(Boolean).join(" · ");
  const scheduleSummary = buildScheduleSummary(league);
  const teamTypeLabel =
    teamType === "individual" ? "Individual" : teamType === "pair" ? "En pareja" : "";
  const suspensionNotice = getActiveLeagueSuspensionNotice(league);
  const resolvedOrganizerLogoUrl =
    organizerLogoUrl ||
    league?.organizerLogoUrl ||
    league?.organizerLogoURL ||
    league?.complejo?.organizerLogoUrl ||
    league?.complejo?.organizerLogoURL ||
    "";

  return (
    <View style={styles.card}>
      <View style={styles.organizerRow}>
        {resolvedOrganizerLogoUrl ? (
          <Image source={{ uri: resolvedOrganizerLogoUrl }} style={styles.organizerLogoThumb} />
        ) : (
          <View style={styles.organizerLogoPlaceholder}>
            <Ionicons color={leagueColors.primaryDark} name="shield-checkmark-outline" size={18} />
          </View>
        )}
        {complexName ? (
          <AppText numberOfLines={1} style={styles.venueText}>
            {complexName}
          </AppText>
        ) : null}
        <View style={styles.organizerRowSpacer} />
        {actions ? <View style={styles.actionsWrap}>{actions}</View> : null}
      </View>

      <AppText style={styles.eyebrow}>LIGA</AppText>
      <AppText numberOfLines={2} style={styles.title}>
        {title}
      </AppText>

      <View style={styles.metaRow}>
        <View style={styles.metaRowLeft}>
          {metaCategory ? (
            <AppText numberOfLines={1} style={styles.categoryText}>
              {metaCategory}
            </AppText>
          ) : null}
        </View>
        <View style={styles.metaItem}>
          <Ionicons color={leagueColors.primaryDark} name="calendar-outline" size={14} />
          <AppText numberOfLines={1} style={styles.metaItemText}>
            {scheduleSummary}
          </AppText>
        </View>
      </View>

      {teamTypeLabel ? (
        <AppText style={styles.statusPlainText}>{teamTypeLabel.toUpperCase()}</AppText>
      ) : null}

      {subtitle ? <AppText style={styles.subtitle}>{subtitle}</AppText> : null}
      {children}
      <LeagueSuspensionNotice notice={suspensionNotice} />
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderColor: "rgba(14, 155, 138, 0.12)",
    borderRadius: 22,
    borderWidth: 1,
    gap: 6,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  organizerRow: {
    alignItems: "center",
    columnGap: 8,
    flexDirection: "row",
    minHeight: 46,
  },
  organizerRowSpacer: {
    flex: 1,
  },
  organizerLogoPlaceholder: {
    alignItems: "center",
    backgroundColor: leagueColors.secondary,
    borderColor: leagueColors.border,
    borderRadius: 999,
    borderWidth: 1,
    height: 42,
    justifyContent: "center",
    width: 42,
  },
  organizerLogoThumb: {
    borderColor: leagueColors.border,
    borderRadius: 999,
    borderWidth: 1,
    height: 42,
    resizeMode: "cover",
    width: 42,
  },
  venueText: {
    color: leagueColors.primaryDark,
    flexShrink: 1,
    fontFamily: "Inter_600SemiBold",
    fontSize: 16,
    lineHeight: 19,
  },
  actionsWrap: {
    marginLeft: spacing.sm,
  },
  eyebrow: {
    color: leagueColors.primaryDark,
    fontFamily: "Inter_900Black",
    fontSize: 11,
    letterSpacing: 0,
    lineHeight: 12,
    marginTop: 2,
  },
  title: {
    color: leagueColors.primaryLight,
    flexShrink: 1,
    fontFamily: "Inter_800ExtraBold",
    fontSize: 21,
    letterSpacing: 0.2,
    lineHeight: 25,
    textAlign: "left",
  },
  metaRow: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: 6,
  },
  metaRowLeft: {
    flex: 1,
    marginRight: spacing.sm,
  },
  categoryText: {
    color: leagueColors.primaryDark,
    fontFamily: "Inter_700Bold",
    fontSize: 13,
  },
  metaItem: {
    alignItems: "center",
    columnGap: 5,
    flexDirection: "row",
    justifyContent: "center",
    minWidth: 0,
  },
  metaItemText: {
    color: leagueColors.primaryDark,
    flexShrink: 1,
    fontFamily: "Inter_800ExtraBold",
    fontSize: 12,
    lineHeight: 15,
    textAlign: "center",
  },
  statusPlainText: {
    color: leagueColors.primaryDark,
    fontFamily: "Inter_900Black",
    fontSize: 12,
    letterSpacing: 0.3,
    marginTop: 4,
    textAlign: "left",
    textTransform: "uppercase",
  },
  subtitle: {
    color: colors.muted,
    fontFamily: "Inter_900Black",
    fontSize: 12,
    letterSpacing: 0.8,
    lineHeight: 15,
    marginTop: 4,
    textAlign: "center",
  },
});
