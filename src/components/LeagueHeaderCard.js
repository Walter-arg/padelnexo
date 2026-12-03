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
      <AppText style={styles.eyebrow}>LIGA</AppText>

      <View style={styles.titleRow}>
        <View style={styles.titleInline}>
          <AppText numberOfLines={2} style={[styles.title, actions ? styles.titleWithActions : null]}>
            {title}
          </AppText>
        </View>
        {actions ? <View style={styles.actionsWrap}>{actions}</View> : null}
      </View>

      <View style={styles.headerBody}>
        {resolvedOrganizerLogoUrl ? (
          <View style={styles.logoWrap}>
            <Image source={{ uri: resolvedOrganizerLogoUrl }} style={styles.organizerLogo} />
          </View>
        ) : null}

        <View style={styles.metaList}>
          {complexName ? (
            <View style={styles.metaItem}>
              <View style={styles.metaIconSlot}>
                <Ionicons color="#2F8FCF" name="business-outline" size={16} />
              </View>
              <AppText numberOfLines={1} style={[styles.metaText, styles.metaTextStrong]}>
                {complexName}
              </AppText>
            </View>
          ) : null}

          {metaCategory ? (
            <View style={styles.metaItem}>
              <View style={styles.metaIconSlot}>
                <Ionicons color={leagueColors.primaryDark} name="ribbon-outline" size={16} />
              </View>
              <AppText numberOfLines={1} style={[styles.metaText, styles.metaTextStrong]}>
                {metaCategory}
              </AppText>
            </View>
          ) : null}

          {teamTypeLabel ? (
            <View style={styles.metaItem}>
              <View style={styles.metaIconSlot}>
                <Ionicons color={leagueColors.primaryDark} name="people-outline" size={16} />
              </View>
              <AppText numberOfLines={1} style={[styles.metaText, styles.metaTextMuted]}>
                {teamTypeLabel}
              </AppText>
            </View>
          ) : null}

          <View style={styles.metaItem}>
            <View style={styles.metaIconSlot}>
              <Ionicons color={leagueColors.primaryDark} name="calendar-outline" size={16} />
            </View>
            <AppText numberOfLines={1} style={[styles.metaText, styles.metaTextMuted]}>
              {scheduleSummary}
            </AppText>
          </View>
        </View>
      </View>

      {subtitle ? <AppText style={styles.subtitle}>{subtitle}</AppText> : null}
      {children}
      <LeagueSuspensionNotice notice={suspensionNotice} />
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderColor: "rgba(31, 111, 207, 0.12)",
    borderRadius: 22,
    borderWidth: 1,
    gap: 6,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  eyebrow: {
    color: leagueColors.primaryDark,
    fontFamily: "Inter_900Black",
    fontSize: 11,
    letterSpacing: 0,
    lineHeight: 12,
    textAlign: "center",
  },
  titleRow: {
    alignItems: "center",
    justifyContent: "center",
    minHeight: 26,
    position: "relative",
  },
  titleInline: {
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 42,
  },
  title: {
    color: leagueColors.primaryLight,
    flexShrink: 1,
    fontFamily: "Inter_800ExtraBold",
    fontSize: 21,
    letterSpacing: 0.3,
    lineHeight: 25,
    textAlign: "center",
  },
  titleWithActions: {
    paddingRight: 6,
  },
  actionsWrap: {
    position: "absolute",
    right: 0,
    top: 0,
  },
  headerBody: {
    alignItems: "center",
    justifyContent: "center",
    minHeight: 64,
    position: "relative",
  },
  logoWrap: {
    alignItems: "center",
    bottom: 0,
    justifyContent: "center",
    left: 0,
    position: "absolute",
    top: 0,
    width: 74,
  },
  organizerLogo: {
    borderRadius: 14,
    height: 60,
    width: 60,
  },
  metaList: {
    alignItems: "flex-start",
    gap: 3,
    maxWidth: "92%",
  },
  metaItem: {
    alignItems: "center",
    columnGap: 8,
    flexDirection: "row",
    justifyContent: "flex-start",
  },
  metaIconSlot: {
    alignItems: "center",
    justifyContent: "center",
    width: 18,
  },
  metaText: {
    flexShrink: 1,
    fontFamily: "Inter_800ExtraBold",
    fontSize: 12,
    lineHeight: 14,
    textAlign: "left",
  },
  metaTextStrong: {
    color: "#101820",
  },
  metaTextMuted: {
    color: colors.muted,
  },
  subtitle: {
    color: colors.muted,
    fontFamily: "Inter_900Black",
    fontSize: 12,
    letterSpacing: 0.8,
    lineHeight: 15,
    textAlign: "center",
  },
});
