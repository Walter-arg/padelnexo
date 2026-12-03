import { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import AppText from "../components/AppText";
import DateTimePicker from "@react-native-community/datetimepicker";
import { Ionicons } from "@expo/vector-icons";
import { SafeAreaView } from "react-native-safe-area-context";

import AppButton from "../components/AppButton";
import AppInput from "../components/AppInput";
import FeedbackModal from "../components/FeedbackModal";
import NumericKeyboardDoneBar from "../components/NumericKeyboardDoneBar";
import OrganizerRequestModal from "../components/OrganizerRequestModal";
import SectionHeader from "../components/SectionHeader";
import SelectField from "../components/SelectField";
import { canAccessAdminPanel } from "../config/admin";
import { colors, leagueColors, spacing } from "../config/theme";
import { useAuth } from "../context/AuthContext";
import {
  buildLeagueCategoryLabel,
  createLeague,
  getLeagueById,
  LEAGUE_BRANCH_OPTIONS,
  LEAGUE_CATEGORY_OPTIONS,
  LEAGUE_SUM_TARGET_OPTIONS,
  LEAGUE_TEAM_TYPE_OPTIONS,
  MATCH_FORMAT_OPTIONS,
  normalizeLeagueDefaults,
  updateLeague,
  updateLeaguePublicLinkConfig,
} from "../services/leaguesService";
import {
  buildPublicationMercadoPagoConfig,
  normalizeMercadoPagoConfig,
} from "../services/mercadoPagoConfigService";
import {
  getOrganizerRestrictionMessage,
  hasActivePlan,
  isApprovedOrganizer,
} from "../services/roleService";
import { buildDateFromTime, isValidTimeValue } from "../utils/timeOfDay";
import { getFriendlyFirestoreErrorMessage } from "../utils/firestoreErrors";
import { useTimePickerDraft } from "../hooks/useTimePickerDraft";

const NUMERIC_KEYBOARD_ACCESSORY_ID = "createLeagueNumericDone";

const CATEGORY_FORMAT_OPTIONS = [
  { label: "Categoria unica", value: "single", description: "Se juega 1 Categoria" },
  { label: "Suma fija", value: "sum_fixed", description: "Se fijan 2 categorias a jugar" },
  { label: "Suma libre", value: "sum_open", description: "La suma de cualquier categoria" },
];

const TEAM_TYPE_OPTIONS_DISPLAY = [
  { label: "Pareja fija", value: "pair" },
  { label: "Individual", value: "individual" },
];

const INDIVIDUAL_SIDE_MODE_OPTIONS_DISPLAY = [
  { label: "Lado fijo (Drive/Reves)", value: "fijo" },
  { label: "Posicion libre", value: "libre" },
];

const BRANCH_OPTIONS_DISPLAY = [
  { label: "Caballeros", value: "Masculino" },
  { label: "Damas", value: "Femenino" },
  { label: "Mixta", value: "Mixto" },
];

const MATCH_DAY_MODE_OPTIONS = [
  { label: "Dia fijo", value: "fixed_day" },
  { label: "A coordinar", value: "weekly_coordination" },
];

const FIXTURE_ROUND_MODE_OPTIONS = [
  { label: "Ida", value: "single" },
  { label: "Ida y vuelta", value: "double" },
];

const REGISTRATION_FEE_OPTIONS = [
  { label: "Sin inscripcion", value: "no" },
  { label: "Con inscripcion inicial", value: "yes" },
];

const MANUAL_APPROVAL_OPTIONS = [
  { label: "Si", value: "yes" },
  { label: "No, automatica", value: "no" },
];

const MATCH_DAY_OPTIONS = [
  { label: "Lunes", value: "monday" },
  { label: "Martes", value: "tuesday" },
  { label: "Miercoles", value: "wednesday" },
  { label: "Jueves", value: "thursday" },
  { label: "Viernes", value: "friday" },
  { label: "Sabado", value: "saturday" },
  { label: "Domingo", value: "sunday" },
];

function getGameModeValue(form) {
  if (form.categoryFormat !== "suma") {
    return "single";
  }

  return form.sumRule === "fixed" ? "sum_fixed" : "sum_open";
}

function normalizePaymentDefaults(paymentDefaults = {}) {
  const registrationFeeEnabled = paymentDefaults.registrationFeeEnabled === true;
  const registrationFeeAmount = Number.parseFloat(
    String(paymentDefaults.registrationFeeAmount ?? "").replace(",", ".")
  );
  const roundPricePerPlayer = Number.parseFloat(
    String(paymentDefaults.roundPricePerPlayer ?? "").replace(",", ".")
  );

  return {
    currency: paymentDefaults.currency || "ARS",
    registrationFeeEnabled,
    registrationFeeAmount:
      registrationFeeEnabled && Number.isFinite(registrationFeeAmount) && registrationFeeAmount > 0
        ? Math.round(registrationFeeAmount * 100) / 100
        : 0,
    roundPricePerPlayer:
      Number.isFinite(roundPricePerPlayer) && roundPricePerPlayer > 0
        ? Math.round(roundPricePerPlayer * 100) / 100
        : 0,
  };
}

function buildPaymentDefaultsFromForm(form = {}) {
  return normalizePaymentDefaults({
    currency: "ARS",
    registrationFeeEnabled: form.registrationFeeMode === "yes",
    registrationFeeAmount: form.registrationFeeMode === "yes" ? form.registrationFeeAmount : "0",
    roundPricePerPlayer: form.roundPricePerPlayer,
  });
}

function buildInitialForm(userData) {
  const hasLeagueDefaults = Boolean(userData?.leagueDefaults);
  const defaults = normalizeLeagueDefaults(userData?.leagueDefaults || {});
  const paymentDefaults = normalizePaymentDefaults(userData?.leaguePaymentDefaults || {});
  const firstComplex = Array.isArray(userData?.complejos) ? userData.complejos[0] : null;

  return {
    name: "",
    complexName: firstComplex?.nombre || "",
    matchDayMode: "fixed_day",
    matchDay: "tuesday",
    matchTimeSlots: [""],
    fixtureRoundMode: "single",
    fixtureDatesCount: calculateRecommendedFixtureDates(defaults.teamType, "8", "single") || "6",
    fixtureMinPlayersCount: "8",
    registrationFeeMode: paymentDefaults.registrationFeeEnabled ? "yes" : "no",
    registrationFeeAmount:
      paymentDefaults.registrationFeeAmount > 0 ? String(paymentDefaults.registrationFeeAmount) : "",
    manualApprovalMode: "yes",
    roundPricePerPlayer:
      paymentDefaults.roundPricePerPlayer > 0 ? String(paymentDefaults.roundPricePerPlayer) : "",
    branch: defaults.branch,
    teamType: defaults.teamType,
    individualSideMode: defaults.individualSideMode,
    categoryFormat: defaults.categoryFormat,
    sumTarget: defaults.sumTarget,
    sumRule: defaults.sumRule,
    fixedCategoryA: defaults.fixedCategoryA,
    fixedCategoryB: defaults.fixedCategoryB,
    matchFormat: defaults.matchFormat,
    singleSetPoints: String(defaults.singleSetPoints),
    singleSetWinByTwo: defaults.singleSetWinByTwo,
    superTieBreakPoints: String(defaults.superTieBreakPoints),
    superTieBreakWinByTwo: defaults.superTieBreakWinByTwo,
    allowWalkover: defaults.allowWalkover,
    pointsWin: hasLeagueDefaults ? String(defaults.pointsWin) : "",
    pointsLoss: hasLeagueDefaults ? String(defaults.pointsLoss) : "",
    threeSetWinPenalty: defaults.threeSetWinPenalty ? String(defaults.threeSetWinPenalty) : "",
    replacementPenalty: hasLeagueDefaults ? String(defaults.replacementPenalty) : "",
    replacementPenaltyMode: defaults.replacementPenaltyMode || "individual",
    replacementQuota: hasLeagueDefaults ? String(defaults.replacementQuota || 0) : "",
    publishReplacementRequests: defaults.publishReplacementRequests === true,
  };
}

function buildFormFromLeague(league, userData) {
  const defaults = normalizeLeagueDefaults({
    branch: league?.sexo,
    teamType: league?.teamType,
    individualSideMode: league?.individualSideMode,
    categoryFormat: league?.modalidadCategoria,
    sumTarget: league?.sumTarget,
    sumRule: league?.sumRule,
    fixedCategoryA: league?.categoriaA,
    fixedCategoryB: league?.categoriaB,
    matchFormat: league?.matchFormat,
    singleSetPoints: league?.singleSetSettings?.pointsToWin,
    singleSetWinByTwo: league?.singleSetSettings?.winByTwo,
    superTieBreakPoints: league?.superTieBreakSettings?.pointsToWin,
    superTieBreakWinByTwo: league?.superTieBreakSettings?.winByTwo,
    allowWalkover: league?.scoringSettings?.allowWalkover,
    pointsWin: league?.scoringSettings?.pointsWin,
    pointsLoss: league?.scoringSettings?.pointsLoss,
    threeSetWinPenalty: league?.scoringSettings?.threeSetWinPenalty,
    replacementPenalty: league?.scoringSettings?.replacementPenalty,
    replacementPenaltyMode: league?.scoringSettings?.replacementPenaltyMode,
    replacementQuota: league?.scoringSettings?.replacementQuota,
    publishReplacementRequests: league?.scoringSettings?.publishReplacementRequests,
  });
  const paymentDefaults = normalizePaymentDefaults(userData?.leaguePaymentDefaults || {});
  const leagueRoundPrice = Number.parseFloat(
    String(league?.paymentConfig?.roundPricePerPlayer ?? "").replace(",", ".")
  );
  const resolvedRoundPrice =
    Number.isFinite(leagueRoundPrice) && leagueRoundPrice > 0
      ? leagueRoundPrice
      : paymentDefaults.roundPricePerPlayer;

  return {
    name: league?.nombre || "",
    complexName: league?.complejoNombre || "",
    matchDayMode: league?.scheduleConfig?.mode || "fixed_day",
    matchDay: league?.scheduleConfig?.dayKey || "tuesday",
    matchTimeSlots:
      Array.isArray(league?.scheduleConfig?.timeSlots) && league.scheduleConfig.timeSlots.length > 0
        ? [...league.scheduleConfig.timeSlots]
        : [""],
    fixtureRoundMode: league?.fixtureConfig?.roundMode === "double" ? "double" : "single",
    fixtureDatesCount: String(league?.fixtureConfig?.roundsCount || 6),
    fixtureMinPlayersCount: String(league?.fixtureConfig?.minPlayersCount || 8),
    registrationFeeMode: league?.paymentConfig?.registrationFeeEnabled ? "yes" : "no",
    registrationFeeAmount:
      league?.paymentConfig?.registrationFeeAmount > 0
        ? String(league.paymentConfig.registrationFeeAmount)
        : "",
    manualApprovalMode: league?.publicLinkConfig?.manualApproval === false ? "no" : "yes",
    roundPricePerPlayer: resolvedRoundPrice > 0 ? String(resolvedRoundPrice) : "",
    branch: defaults.branch,
    teamType: defaults.teamType,
    individualSideMode: defaults.individualSideMode,
    categoryFormat: defaults.categoryFormat,
    sumTarget: defaults.sumTarget,
    sumRule: defaults.sumRule,
    fixedCategoryA: defaults.fixedCategoryA,
    fixedCategoryB: defaults.fixedCategoryB,
    matchFormat: defaults.matchFormat,
    singleSetPoints: String(defaults.singleSetPoints),
    singleSetWinByTwo: defaults.singleSetWinByTwo,
    superTieBreakPoints: String(defaults.superTieBreakPoints),
    superTieBreakWinByTwo: defaults.superTieBreakWinByTwo,
    allowWalkover: defaults.allowWalkover,
    pointsWin: String(defaults.pointsWin),
    pointsLoss: String(defaults.pointsLoss),
    threeSetWinPenalty: defaults.threeSetWinPenalty ? String(defaults.threeSetWinPenalty) : "",
    replacementPenalty: String(defaults.replacementPenalty),
    replacementPenaltyMode: defaults.replacementPenaltyMode || "individual",
    replacementQuota: String(defaults.replacementQuota || 0),
    publishReplacementRequests: defaults.publishReplacementRequests === true,
  };
}

function ChipGroup({ onChange, options, value, wrapStyle }) {
  return (
    <View style={[styles.chipRow, wrapStyle]}>
      {options.map((option) => {
        const isActive = option.value === value;

        return (
          <Pressable
            key={option.value}
            onPress={() => onChange(option.value)}
            style={[styles.chip, isActive && styles.chipActive]}
          >
            {option.icon ? (
              <Ionicons
                name={option.icon}
                size={16}
                color={isActive ? "#FFFFFF" : colors.muted}
                style={styles.chipIcon}
              />
            ) : null}
            <AppText style={[styles.chipText, isActive && styles.chipTextActive]}>
              {option.label}
            </AppText>
            {option.description ? (
              <AppText
                style={[styles.chipDescription, isActive && styles.chipDescriptionActive]}
              >
                {option.description}
              </AppText>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}

function SegmentedControl({ onChange, options, value }) {
  return (
    <View style={styles.segmentedTrack}>
      {options.map((option) => {
        const isActive = option.value === value;
        return (
          <Pressable
            key={option.value}
            onPress={() => onChange(option.value)}
            style={[styles.segmentedOption, isActive && styles.segmentedOptionActive]}
          >
            <AppText style={[styles.segmentedText, isActive && styles.segmentedTextActive]}>
              {option.label}
            </AppText>
          </Pressable>
        );
      })}
    </View>
  );
}

function RadioCardGroup({ onChange, options, value }) {
  return (
    <View style={styles.radioGroup}>
      {options.map((option) => {
        const isActive = option.value === value;
        return (
          <Pressable
            key={option.value}
            onPress={() => onChange(option.value)}
            style={[styles.radioCard, isActive && styles.radioCardActive]}
          >
            <View style={styles.radioCardContent}>
              <AppText style={[styles.radioCardLabel, isActive && styles.radioCardLabelActive]}>
                {option.label}
              </AppText>
              {option.description ? (
                <AppText style={[styles.radioCardDesc, isActive && styles.radioCardDescActive]}>
                  {option.description}
                </AppText>
              ) : null}
            </View>
            <View style={[styles.radioCardDot, isActive && styles.radioCardDotActive]}>
              {isActive ? <View style={styles.radioCardDotInner} /> : null}
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

function sanitizeDecimal(value) {
  const normalizedValue = String(value || "").replace(",", ".").replace(/[^0-9.]/g, "");
  const [integerPart = "", ...decimalParts] = normalizedValue.split(".");
  const decimalPart = decimalParts.join("");

  if (!normalizedValue.includes(".")) {
    return integerPart;
  }

  return `${integerPart || "0"}.${decimalPart.slice(0, 2)}`;
}

function sanitizeInteger(value) {
  return String(value || "").replace(/[^0-9]/g, "");
}

function calculateRecommendedFixtureDates(teamType, participantsCountValue, roundMode = "single") {
  const participantsCount = Number.parseInt(String(participantsCountValue || ""), 10);

  if (!Number.isInteger(participantsCount) || participantsCount <= 1) {
    return "";
  }

  const teamsCount = teamType === "pair" ? participantsCount : Math.floor(participantsCount / 2);

  if (teamsCount <= 1) {
    return "";
  }

  const firstLegRounds = teamsCount % 2 === 0 ? teamsCount - 1 : teamsCount;
  const multiplier = roundMode === "double" ? 2 : 1;

  return String(firstLegRounds * multiplier);
}

function normalizeTimeSlots(slots = []) {
  return [...new Set(slots.map((slot) => String(slot || "").trim()).filter(Boolean))];
}

function InlineNumberField({
  label,
  value,
  onChangeText,
  placeholder = "",
  editable = true,
  keyboardType = "decimal-pad",
  rightContent = null,
  rowStyle,
  labelStyle,
  labelNumberOfLines,
  inputWrapStyle,
}) {
  return (
    <View style={[styles.inlineFieldRow, rowStyle]}>
      <AppText numberOfLines={labelNumberOfLines} style={[styles.inlineFieldLabel, labelStyle]}>
        {label}
      </AppText>
      {rightContent ? <View style={styles.inlineRightGroup}>{rightContent}</View> : null}
      <View
        style={[
          styles.inlineInputWrap,
          inputWrapStyle,
          !editable && styles.inlineInputWrapDisabled,
        ]}
      >
        <AppInput
          autoCapitalize="none"
          containerStyle={styles.inlineInputContainer}
          editable={editable}
          inputStyle={styles.inlineInput}
          keyboardType={keyboardType}
          label=""
          labelStyle={styles.hiddenInlineInputLabel}
          onChangeText={onChangeText}
          placeholder={placeholder}
          value={value}
        />
      </View>
    </View>
  );
}

export default function CreateLeagueScreen({ navigation, route }) {
  const { updateProfile, userData } = useAuth();
  const leagueId = route?.params?.leagueId || "";
  const isEditing = Boolean(leagueId);
  const [form, setForm] = useState(() => buildInitialForm(userData));
  const [selectedBaseLocation, setSelectedBaseLocation] = useState(() => {
    const firstComplex = Array.isArray(userData?.complejos) ? userData.complejos[0] : null;
    if (firstComplex?.localidad?.nombre) {
      return {
        nombre: firstComplex.localidad.nombre,
        provincia: firstComplex.localidad.provincia || "",
        pais: "Argentina",
      };
    }
    const name = userData?.localidad?.nombre || userData?.city || "";
    if (!name) return null;
    return {
      nombre: name,
      provincia:
        userData?.localidad?.provincia ||
        userData?.province ||
        userData?.location?.provincia ||
        "",
      pais: userData?.localidad?.pais || userData?.location?.pais || "Argentina",
    };
  });
  const [submitting, setSubmitting] = useState(false);
  const [savingAdditional, setSavingAdditional] = useState(false);
  const [isComplexVisible, setIsComplexVisible] = useState(false);
  const [isComplexRequestVisible, setIsComplexRequestVisible] = useState(false);
  const [isSumVisible, setIsSumVisible] = useState(false);
  const [isCategoryAVisible, setIsCategoryAVisible] = useState(false);
  const [isCategoryBVisible, setIsCategoryBVisible] = useState(false);
  const [isAdditionalVisible, setIsAdditionalVisible] = useState(false);
  const [feedback, setFeedback] = useState({
    visible: false,
    title: "",
    message: "",
    tone: "default",
  });
  const [loadingLeague, setLoadingLeague] = useState(isEditing);
  const [editingLeague, setEditingLeague] = useState(null);
  const organizerMercadoPagoConfig = useMemo(
    () => normalizeMercadoPagoConfig(userData?.mercadoPagoConfig),
    [userData?.mercadoPagoConfig]
  );
  const leagueMercadoPagoConfig = useMemo(
    () =>
      isEditing
        ? {
            ...buildPublicationMercadoPagoConfig(organizerMercadoPagoConfig, "ligas"),
            ...(editingLeague?.paymentConfig?.mercadoPago || {}),
          }
        : buildPublicationMercadoPagoConfig(organizerMercadoPagoConfig, "ligas"),
    [editingLeague?.paymentConfig?.mercadoPago, isEditing, organizerMercadoPagoConfig]
  );
  // Ver src/hooks/useTimePickerDraft.js: mantiene el valor "en progreso" del
  // picker en un estado local propio mientras esta abierto (en vez de
  // escribir en `form`, que maneja TODA esta pantalla, en cada tick del
  // spinner de iOS), descarta cualquier fecha "epoch" espurea que el picker
  // nativo pueda disparar por una condicion de carrera de iOS, y confirma
  // (onConfirm) una sola vez, al cerrar.
  const timePicker = useTimePickerDraft((targetIndex, value) => updateTimeSlot(targetIndex, value));

  const organizerComplexOptions = useMemo(
    () =>
      (userData?.complejos || []).map((complex) => ({
        label: complex.nombre,
        value: complex.nombre,
      })),
    [userData?.complejos]
  );

  const selectedComplex = useMemo(
    () =>
      (userData?.complejos || []).find((complex) => complex.nombre === form.complexName) || null,
    [form.complexName, userData?.complejos]
  );

  // Auto-set localidad from the selected complex
  useEffect(() => {
    if (selectedComplex?.localidad?.nombre) {
      setSelectedBaseLocation({
        nombre: selectedComplex.localidad.nombre,
        provincia: selectedComplex.localidad.provincia || "",
        pais: "Argentina",
      });
    }
  }, [selectedComplex]);

  const canCreateLeague =
    (isApprovedOrganizer(userData) && hasActivePlan(userData)) || canAccessAdminPanel(userData);
  const selectedGameMode = getGameModeValue(form);
  const filteredFirstCategoryOptions = useMemo(() => {
    if (selectedGameMode !== "sum_fixed" || !form.sumTarget) {
      return LEAGUE_CATEGORY_OPTIONS;
    }

    const targetValue = Number.parseInt(form.sumTarget, 10);

    return LEAGUE_CATEGORY_OPTIONS.filter((option) => {
      const complement = targetValue - option.numericValue;

      return LEAGUE_CATEGORY_OPTIONS.some((candidate) => candidate.numericValue === complement);
    });
  }, [form.sumTarget, selectedGameMode]);
  const filteredSecondCategoryOptions = useMemo(() => {
    if (selectedGameMode !== "sum_fixed" || !form.sumTarget || !form.fixedCategoryA) {
      return LEAGUE_CATEGORY_OPTIONS;
    }

    const firstCategory = LEAGUE_CATEGORY_OPTIONS.find(
      (option) => option.value === form.fixedCategoryA
    );
    const targetValue = Number.parseInt(form.sumTarget, 10);

    if (!firstCategory || Number.isNaN(targetValue)) {
      return LEAGUE_CATEGORY_OPTIONS;
    }

    const complement = targetValue - firstCategory.numericValue;

    return LEAGUE_CATEGORY_OPTIONS.filter((option) => option.numericValue === complement);
  }, [form.fixedCategoryA, form.sumTarget, selectedGameMode]);
  const sumPreview = buildLeagueCategoryLabel(
    form.branch,
    form.categoryFormat,
    form.sumTarget,
    form.sumRule,
    form.fixedCategoryA,
    form.fixedCategoryB
  );

  const showFeedback = (title, message, tone = "default") => {
    setFeedback({
      visible: true,
      title,
      message,
      tone,
    });
  };

  const updateField = (field, value) => {
    setForm((current) => ({
      ...current,
      [field]: value,
    }));
  };

  const updateFixtureRoundMode = (value) => {
    setForm((current) => ({
      ...current,
      fixtureRoundMode: value,
      fixtureDatesCount:
        calculateRecommendedFixtureDates(current.teamType, current.fixtureMinPlayersCount, value) ||
        current.fixtureDatesCount,
    }));
  };

  const updateFixtureMinPlayersCount = (value) => {
    const nextValue = sanitizeInteger(value).slice(0, 2);

    setForm((current) => ({
      ...current,
      fixtureMinPlayersCount: nextValue,
      fixtureDatesCount:
        calculateRecommendedFixtureDates(current.teamType, nextValue, current.fixtureRoundMode) ||
        current.fixtureDatesCount,
    }));
  };

  const updateTimeSlot = (index, value) => {
    setForm((current) => {
      const nextSlots = [...current.matchTimeSlots];
      nextSlots[index] = value;

      return {
        ...current,
        matchTimeSlots: nextSlots,
      };
    });
  };

  const addTimeSlot = () => {
    setForm((current) => {
      if (current.matchTimeSlots.length >= 4) {
        return current;
      }

      return {
        ...current,
        matchTimeSlots: [...current.matchTimeSlots, ""],
      };
    });
  };

  const removeTimeSlot = (index) => {
    setForm((current) => {
      if (current.matchTimeSlots.length === 1) {
        // En "a coordinar" el horario es opcional: se puede sacar el unico
        // que queda y dejar la liga sin ningun horario fijo cargado. En los
        // demas modos sigue siendo obligatorio al menos uno.
        if (current.matchDayMode === "weekly_coordination") {
          return {
            ...current,
            matchTimeSlots: [],
          };
        }

        return {
          ...current,
          matchTimeSlots: [""],
        };
      }

      return {
        ...current,
        matchTimeSlots: current.matchTimeSlots.filter((_, slotIndex) => slotIndex !== index),
      };
    });
  };

  const openTimePicker = (index) => {
    timePicker.open(index, form.matchTimeSlots[index]);
  };

  const showSuperTieBreakSettings = form.matchFormat === "two_sets_super_tiebreak";
  const showSingleSetSettings = form.matchFormat === "single_set";
  const paymentDefaults = normalizePaymentDefaults(userData?.leaguePaymentDefaults || {});
  const leagueHasOwnRoundPrice = Number(editingLeague?.paymentConfig?.roundPricePerPlayer || 0) > 0;
  const isUsingDefaultRoundPrice =
    isEditing && !leagueHasOwnRoundPrice && paymentDefaults.roundPricePerPlayer > 0;

  useEffect(() => {
    const name = userData?.localidad?.nombre || userData?.city || "";

    if (!name) {
      return;
    }

    setSelectedBaseLocation((current) => {
      if (current?.nombre) {
        return current;
      }

      return {
        nombre: name,
        provincia:
          userData?.localidad?.provincia ||
          userData?.province ||
          userData?.location?.provincia ||
          "",
        pais: userData?.localidad?.pais || userData?.location?.pais || "Argentina",
      };
    });
  }, [userData]);

  useEffect(() => {
    let isMounted = true;

    if (!isEditing) {
      setLoadingLeague(false);
      return () => {
        isMounted = false;
      };
    }

    const loadLeague = async () => {
      try {
        setLoadingLeague(true);
        const league = await getLeagueById(leagueId);

        if (!isMounted) {
          return;
        }

        setEditingLeague(league);
        setForm(buildFormFromLeague(league, userData));
        setSelectedBaseLocation(
          league?.localidad
            ? {
                nombre: league.localidad,
                provincia: league.provincia || "",
                pais: "Argentina",
              }
            : null
        );
      } catch (error) {
        if (isMounted) {
          showFeedback(
            "No pudimos cargar la liga",
            error?.message || "Intenta nuevamente en unos instantes.",
            "danger"
          );
        }
      } finally {
        if (isMounted) {
          setLoadingLeague(false);
        }
      }
    };

    loadLeague();

    return () => {
      isMounted = false;
    };
  }, [isEditing, leagueId, userData?.leaguePaymentDefaults]);

  useEffect(() => {
    if (selectedGameMode !== "sum_fixed") {
      return;
    }

    if (
      form.fixedCategoryA &&
      !filteredFirstCategoryOptions.some((option) => option.value === form.fixedCategoryA)
    ) {
      setForm((current) => ({
        ...current,
        fixedCategoryA: "",
        fixedCategoryB: "",
      }));
      return;
    }

    if (
      form.fixedCategoryB &&
      !filteredSecondCategoryOptions.some((option) => option.value === form.fixedCategoryB)
    ) {
      setForm((current) => ({
        ...current,
        fixedCategoryB: "",
      }));
    }
  }, [
    filteredFirstCategoryOptions,
    filteredSecondCategoryOptions,
    form.fixedCategoryA,
    form.fixedCategoryB,
    selectedGameMode,
  ]);

  const validateForm = () => {
    if (!canCreateLeague) {
      showFeedback("Acceso restringido", getOrganizerRestrictionMessage(userData), "danger");
      return false;
    }

    if (!form.name.trim()) {
      showFeedback("Falta el nombre", "Ingresa un nombre para la liga.", "danger");
      return false;
    }

    if (!selectedComplex) {
      showFeedback("Falta el complejo", "Selecciona un complejo organizador.", "danger");
      return false;
    }

    if (!selectedBaseLocation?.nombre) {
      showFeedback(
        "Falta la localidad base",
        "Selecciona la localidad base de la liga.",
        "danger"
      );
      return false;
    }

    if (form.matchDayMode === "fixed_day" && !form.matchDay) {
      showFeedback("Falta el dia", "Selecciona el dia fijo en el que se juega la liga.", "danger");
      return false;
    }

    const normalizedTimeSlots = normalizeTimeSlots(form.matchTimeSlots);

    if (form.matchDayMode !== "weekly_coordination" && normalizedTimeSlots.length === 0) {
      showFeedback(
        "Falta el horario",
        "Agrega al menos un horario posible para los partidos de la liga.",
        "danger"
      );
      return false;
    }

    if (!form.fixtureDatesCount || Number.parseInt(form.fixtureDatesCount, 10) < 1) {
      showFeedback(
        "Faltan las fechas",
        "Indica cuantas fechas quieres que tenga la liga.",
        "danger"
      );
      return false;
    }

    const hasInvalidTimeSlot = normalizedTimeSlots.some((slot) => !isValidTimeValue(slot));

    if (hasInvalidTimeSlot) {
      showFeedback(
        "Horario invalido",
        "Usa horarios validos en formato 24 hs, por ejemplo 19:00 o 20:30.",
        "danger"
      );
      return false;
    }

    if (form.categoryFormat === "suma") {
      if (!form.sumTarget) {
        showFeedback("Falta la suma", "Selecciona que suma va a jugar la liga.", "danger");
        return false;
      }

      if (form.sumRule === "fixed") {
        if (!form.fixedCategoryA || !form.fixedCategoryB) {
          showFeedback(
            "Faltan categorias",
            "Selecciona las dos categorias fijas de la suma.",
            "danger"
          );
          return false;
        }

        const firstValue = Number.parseInt(form.fixedCategoryA, 10) || 0;
        const secondValue = Number.parseInt(form.fixedCategoryB, 10) || 0;
        const targetValue = Number.parseInt(form.sumTarget, 10) || 0;

        if (firstValue + secondValue !== targetValue) {
          showFeedback(
            "La suma no coincide",
            "Las categorias fijas deben coincidir exactamente con la suma seleccionada.",
            "danger"
          );
          return false;
        }
      }
    }

    if (form.categoryFormat !== "suma" && !form.fixedCategoryA) {
      showFeedback("Falta la categoria", "Selecciona la categoria de la liga.", "danger");
      return false;
    }

    const roundPrice = Number.parseFloat(String(form.roundPricePerPlayer || "").replace(",", "."));

    if (!Number.isFinite(roundPrice) || roundPrice <= 0) {
      showFeedback(
        "Falta el precio por fecha",
        "Indica el precio de cada fecha por jugador.",
        "danger"
      );
      return false;
    }

    if (form.registrationFeeMode === "yes") {
      const registrationFee = Number.parseFloat(
        String(form.registrationFeeAmount || "").replace(",", ".")
      );

      if (!Number.isFinite(registrationFee) || registrationFee <= 0) {
        showFeedback(
          "Falta la inscripcion",
          "Indica el monto de la inscripcion inicial.",
          "danger"
        );
        return false;
      }
    }

    if (showSingleSetSettings) {
      const singleSetPoints = Number.parseInt(form.singleSetPoints, 10);

      if (!Number.isInteger(singleSetPoints) || singleSetPoints <= 0) {
        showFeedback(
          "Falta el set",
          "Indica con un numero entero en cuantos puntos finaliza el set unico.",
          "danger"
        );
        return false;
      }
    }

    if (showSuperTieBreakSettings) {
      const superTieBreakPoints = Number.parseInt(form.superTieBreakPoints, 10);

      if (!Number.isInteger(superTieBreakPoints) || superTieBreakPoints <= 0) {
        showFeedback(
          "Falta el super tie break",
          "Indica con un numero entero en cuantos puntos finaliza el super tie break.",
          "danger"
        );
        return false;
      }
    }

    if (!form.pointsWin) {
      showFeedback(
        "Faltan puntos",
        "Define los puntos por partido ganado para esta configuracion.",
        "danger"
      );
      return false;
    }

    if (!form.replacementPenalty) {
      showFeedback(
        "Falta descuento",
        "Define cuantos puntos se descuentan por reemplazos.",
        "danger"
      );
      return false;
    }

    return true;
  };

  const handleSubmit = async () => {
    if (!validateForm()) {
      return;
    }

    try {
      setSubmitting(true);

      const payload = {
        name: form.name,
        complex: selectedComplex,
        baseLocation: selectedBaseLocation,
        matchDayMode: form.matchDayMode,
        matchDay: form.matchDayMode === "fixed_day" ? form.matchDay : "",
        matchTimeSlots: normalizeTimeSlots(form.matchTimeSlots),
        fixtureRoundMode: form.fixtureRoundMode,
        fixtureDatesCount: form.fixtureDatesCount,
        fixtureMinPlayersCount: form.fixtureMinPlayersCount,
        registrationFeeEnabled: form.registrationFeeMode === "yes",
        registrationFeeAmount: form.registrationFeeMode === "yes" ? form.registrationFeeAmount : "0",
        roundPricePerPlayer: form.roundPricePerPlayer,
        branch: form.branch,
        teamType: form.teamType,
        individualSideMode: form.individualSideMode,
        categoryFormat: form.categoryFormat,
        sumTarget: form.sumTarget,
        sumRule: form.sumRule,
        fixedCategoryA: form.fixedCategoryA,
        fixedCategoryB: form.fixedCategoryB,
        matchFormat: form.matchFormat,
        singleSetPoints: form.singleSetPoints,
        singleSetWinByTwo: form.singleSetWinByTwo,
        superTieBreakPoints: form.superTieBreakPoints,
        superTieBreakWinByTwo: form.superTieBreakWinByTwo,
        allowWalkover: form.allowWalkover,
        pointsWin: form.pointsWin || "0",
        pointsLoss: form.pointsLoss,
        pointsWalkoverWin: form.pointsWin,
        threeSetWinPenalty: form.threeSetWinPenalty,
        replacementPenalty: form.replacementPenalty,
        replacementPenaltyMode: form.replacementPenaltyMode,
        replacementQuota: form.replacementQuota || "0",
        publishReplacementRequests: form.publishReplacementRequests === true,
      };

      if (isEditing) {
        await updateLeague(leagueId, userData, payload, editingLeague);
        await updateLeaguePublicLinkConfig(leagueId, {
          ...(editingLeague?.publicLinkConfig || {}),
          manualApproval: form.manualApprovalMode === "yes",
        });
        showFeedback(
          "Liga actualizada",
          "Los cambios se guardaron solo para esta liga.",
          "success"
        );
      } else {
        const createdLeague = await createLeague(userData, payload);
        await updateLeaguePublicLinkConfig(createdLeague.id, {
          manualApproval: form.manualApprovalMode === "yes",
        });

        await updateProfile({
          leagueDefaults: normalizeLeagueDefaults({
            branch: form.branch,
            teamType: form.teamType,
            individualSideMode: form.individualSideMode,
            categoryFormat: form.categoryFormat,
            sumTarget: form.sumTarget,
            sumRule: form.sumRule,
            fixedCategoryA: form.fixedCategoryA,
            fixedCategoryB: form.fixedCategoryB,
            matchFormat: form.matchFormat,
            singleSetPoints: form.singleSetPoints,
            singleSetWinByTwo: form.singleSetWinByTwo,
            superTieBreakPoints: form.superTieBreakPoints,
            superTieBreakWinByTwo: form.superTieBreakWinByTwo,
            allowWalkover: form.allowWalkover,
            pointsWin: form.pointsWin || "0",
            pointsLoss: form.pointsLoss,
            pointsWalkoverWin: form.pointsWin,
            threeSetWinPenalty: form.threeSetWinPenalty,
            replacementPenalty: form.replacementPenalty,
            replacementPenaltyMode: form.replacementPenaltyMode,
            replacementQuota: form.replacementQuota || "0",
            publishReplacementRequests: form.publishReplacementRequests === true,
          }),
          leaguePaymentDefaults: buildPaymentDefaultsFromForm(form),
        });

        showFeedback(
          "Liga creada",
          "La liga se guardo correctamente y esta configuracion quedo como base para la proxima.",
          "success"
        );
      }
    } catch (error) {
      console.error("[CreateLeagueScreen] no se pudo guardar la liga", error);
      showFeedback(
        isEditing ? "No pudimos actualizar la liga" : "No pudimos crear la liga",
        getFriendlyFirestoreErrorMessage(error, {
          permissionDeniedMessage: "No tenés permiso para editar esta liga.",
        }),
        "danger"
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveAdditionalSettings = async () => {
    // Cerrar el modal de ajustes antes de avisar: en iOS el FeedbackModal
    // no puede presentarse arriba de este Modal si se queda abierto.
    if (showSingleSetSettings) {
      const singleSetPoints = Number.parseInt(form.singleSetPoints, 10);

      if (!Number.isInteger(singleSetPoints) || singleSetPoints <= 0) {
        setIsAdditionalVisible(false);
        showFeedback(
          "Falta el set",
          "Indica con un numero entero en cuantos puntos finaliza el set unico.",
          "danger"
        );
        return;
      }
    }

    if (showSuperTieBreakSettings) {
      const superTieBreakPoints = Number.parseInt(form.superTieBreakPoints, 10);

      if (!Number.isInteger(superTieBreakPoints) || superTieBreakPoints <= 0) {
        setIsAdditionalVisible(false);
        showFeedback(
          "Falta el super tie break",
          "Indica con un numero entero en cuantos puntos finaliza el super tie break.",
          "danger"
        );
        return;
      }
    }

    if (isEditing) {
      setIsAdditionalVisible(false);
      showFeedback(
        "Ajustes listos",
        "Estos cambios se aplicaran solo a esta liga cuando guardes la edicion.",
        "success"
      );
      return;
    }

    try {
      setSavingAdditional(true);

      await updateProfile({
        leagueDefaults: normalizeLeagueDefaults({
          branch: form.branch,
          teamType: form.teamType,
          individualSideMode: form.individualSideMode,
          categoryFormat: form.categoryFormat,
          sumTarget: form.sumTarget,
          sumRule: form.sumRule,
          fixedCategoryA: form.fixedCategoryA,
          fixedCategoryB: form.fixedCategoryB,
          matchFormat: form.matchFormat,
          singleSetPoints: form.singleSetPoints,
          singleSetWinByTwo: form.singleSetWinByTwo,
          superTieBreakPoints: form.superTieBreakPoints,
          superTieBreakWinByTwo: form.superTieBreakWinByTwo,
          allowWalkover: form.allowWalkover,
          pointsWin: form.pointsWin || "0",
          pointsLoss: form.pointsLoss,
          pointsWalkoverWin: form.pointsWin,
          threeSetWinPenalty: form.threeSetWinPenalty,
          replacementPenalty: form.replacementPenalty,
          replacementPenaltyMode: form.replacementPenaltyMode,
          replacementQuota: form.replacementQuota || "0",
          publishReplacementRequests: form.publishReplacementRequests === true,
        }),
      });

      setIsAdditionalVisible(false);
      showFeedback(
        "Configuracion guardada",
        "La configuracion adicional quedo guardada como base para tus proximas ligas.",
        "success"
      );
    } catch (error) {
      setIsAdditionalVisible(false);
      showFeedback(
        "No pudimos guardar la configuracion",
        error?.message || "Intenta nuevamente en unos instantes.",
        "danger"
      );
    } finally {
      setSavingAdditional(false);
    }
  };

  if (!canCreateLeague) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <SectionHeader onBack={() => navigation.goBack()} subtitle="Crear liga" />
        <View style={styles.backgroundOrbTop} />
        <View style={styles.backgroundOrbBottom} />

        <View style={styles.content}>
          <View style={styles.heroCard}>
            <AppText style={styles.heroTitle}>Acceso restringido</AppText>
            <AppText style={styles.heroText}>{getOrganizerRestrictionMessage(userData)}</AppText>
          </View>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <SectionHeader
        onBack={() => navigation.goBack()}
        subtitle={isEditing ? "Editar liga" : "Crear liga"}
      />
      <View style={styles.backgroundOrbTop} />
      <View style={styles.backgroundOrbBottom} />

      {loadingLeague ? (
        <View style={styles.loaderWrap}>
          <ActivityIndicator color={leagueColors.primaryDark} />
          <AppText style={styles.loaderText}>Cargando datos de la liga...</AppText>
        </View>
      ) : (
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        keyboardVerticalOffset={Platform.OS === "ios" ? 90 : 0}
        style={styles.keyboardAvoidingWrap}
      >
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.card}>
          <AppInput
            autoCapitalize="words"
            label="Nombre de la liga"
            labelStyle={styles.centeredFieldLabel}
            onChangeText={(value) => updateField("name", value.slice(0, 40))}
            placeholder="Ej. Clausura Zona Centro"
            value={form.name}
          />
          <SelectField
            containerStyle={styles.fieldSpacing}
            label="Complejo"
            labelStyle={styles.centeredFieldLabel}
            onClose={() => setIsComplexVisible(false)}
            onOpen={() => setIsComplexVisible(true)}
            onSelect={(value) => updateField("complexName", value)}
            options={organizerComplexOptions}
            placeholder="Selecciona un complejo"
            renderModalFooter={() => (
              <Pressable
                onPress={() => {
                  setIsComplexVisible(false);
                  setIsComplexRequestVisible(true);
                }}
                style={({ pressed }) => [
                  styles.requestComplexButton,
                  pressed && styles.requestComplexButtonPressed,
                ]}
              >
                <View style={styles.requestComplexIcon}>
                  <Ionicons color={leagueColors.primaryDark} name="add" size={16} />
                </View>
                <View style={styles.requestComplexCopy}>
                  <AppText style={styles.requestComplexTitle}>Agregar complejo</AppText>
                </View>
              </Pressable>
            )}
            value={form.complexName}
            visible={isComplexVisible}
          />
        </View>

        <View style={styles.card}>
          <AppText style={styles.sectionTitleCentered}>Tipo de liga</AppText>
          <SegmentedControl
            onChange={(value) =>
              setForm((current) => ({
                ...current,
                teamType: value,
                fixtureDatesCount:
                  calculateRecommendedFixtureDates(
                    value,
                    current.fixtureMinPlayersCount,
                    current.fixtureRoundMode
                  ) || current.fixtureDatesCount,
              }))
            }
            options={TEAM_TYPE_OPTIONS_DISPLAY}
            value={form.teamType}
          />

          {form.teamType === "individual" ? (
            <>
              <AppText style={styles.chipGroupLabel}>Posicion de juego</AppText>
              <SegmentedControl
                onChange={(value) => updateField("individualSideMode", value)}
                options={INDIVIDUAL_SIDE_MODE_OPTIONS_DISPLAY}
                value={form.individualSideMode}
              />
            </>
          ) : null}

          <AppText style={styles.chipGroupLabel}>Generos</AppText>
          <SegmentedControl
            onChange={(value) => updateField("branch", value)}
            options={BRANCH_OPTIONS_DISPLAY}
            value={form.branch}
          />

          <AppText style={styles.chipGroupLabel}>Modalidad de categoria</AppText>
          <RadioCardGroup
            onChange={(value) =>
              setForm((current) => ({
                ...current,
                categoryFormat: value === "single" ? "libre" : "suma",
                sumRule: value === "sum_fixed" ? "fixed" : "open",
                sumTarget: value === "single" ? "" : current.sumTarget,
                fixedCategoryA: value === "sum_open" ? "" : current.fixedCategoryA,
                fixedCategoryB: value === "sum_fixed" ? current.fixedCategoryB : "",
              }))
            }
            options={CATEGORY_FORMAT_OPTIONS}
            value={selectedGameMode}
          />

          {selectedGameMode === "single" ? (
            <View style={styles.sumCard}>
              <SelectField
                label="Categoria"
                onClose={() => setIsCategoryAVisible(false)}
                onOpen={() => setIsCategoryAVisible(true)}
                onSelect={(value) => updateField("fixedCategoryA", value)}
                options={LEAGUE_CATEGORY_OPTIONS}
                placeholder="Selecciona una categoria"
                value={form.fixedCategoryA}
                visible={isCategoryAVisible}
              />
            </View>
          ) : null}

          {form.categoryFormat === "suma" ? (
            <View style={styles.sumCard}>
              <SelectField
                label=""
                onClose={() => setIsSumVisible(false)}
                onOpen={() => setIsSumVisible(true)}
                onSelect={(value) => updateField("sumTarget", value)}
                options={LEAGUE_SUM_TARGET_OPTIONS}
                placeholder="Selecciona una suma"
                value={form.sumTarget}
                visible={isSumVisible}
              />

              {selectedGameMode === "sum_fixed" ? (
                <View style={styles.sumSelectorsRow}>
                  <SelectField
                    containerStyle={styles.sumField}
                    label={form.branch === "Mixto" ? "Caballeros" : "Categoria 1"}
                    labelStyle={styles.centeredFieldLabel}
                    onClose={() => setIsCategoryAVisible(false)}
                    onOpen={() => setIsCategoryAVisible(true)}
                    onSelect={(value) =>
                      setForm((current) => ({
                        ...current,
                        fixedCategoryA: value,
                        fixedCategoryB: "",
                      }))
                    }
                    options={filteredFirstCategoryOptions}
                    placeholder="Elegir"
                    value={form.fixedCategoryA}
                    visible={isCategoryAVisible}
                  />
                  <SelectField
                    containerStyle={styles.sumField}
                    label={form.branch === "Mixto" ? "Damas" : "Categoria 2"}
                    labelStyle={styles.centeredFieldLabel}
                    onClose={() => setIsCategoryBVisible(false)}
                    onOpen={() => setIsCategoryBVisible(true)}
                    onSelect={(value) => updateField("fixedCategoryB", value)}
                    options={filteredSecondCategoryOptions}
                    placeholder="Elegir"
                    value={form.fixedCategoryB}
                    visible={isCategoryBVisible}
                  />
                </View>
              ) : (
                <AppText style={styles.helperInlineText}>
                  En suma libre solo elegis la suma objetivo.
                </AppText>
              )}
            </View>
          ) : null}


        </View>

        <View style={styles.card}>
          <AppText style={styles.sectionTitleCentered}>Dia y horarios de juego</AppText>
          <ChipGroup
            onChange={(value) =>
              setForm((current) => ({
                ...current,
                matchDayMode: value,
                matchDay: value === "fixed_day" ? current.matchDay || "tuesday" : "",
              }))
            }
            options={MATCH_DAY_MODE_OPTIONS}
            value={form.matchDayMode}
          />

          {form.matchDayMode === "fixed_day" ? (
            <>
              <AppText style={styles.subsectionLabel}>Dia fijo de la semana</AppText>
              <ChipGroup
                onChange={(value) => updateField("matchDay", value)}
                options={MATCH_DAY_OPTIONS}
                value={form.matchDay}
                wrapStyle={styles.secondaryChipGroup}
              />
            </>
          ) : (
            <AppText style={styles.helperInlineText}>
              Cada fecha se coordina con la contra durante la semana en curso.
            </AppText>
          )}

          <View style={styles.scheduleHeaderRow}>
            <AppText style={styles.subsectionLabel}>
              Horarios posibles
              {form.matchDayMode === "weekly_coordination" ? " (opcional)" : ""}
            </AppText>
            {form.matchTimeSlots.length < 4 ? (
              <Pressable
                onPress={addTimeSlot}
                style={({ pressed }) => [
                  styles.addSlotButton,
                  pressed ? styles.additionalButtonPressed : null,
                ]}
              >
                <Ionicons color={leagueColors.primaryDark} name="add" size={15} />
                <AppText style={styles.addSlotButtonText}>Agregar horario</AppText>
              </Pressable>
            ) : null}
          </View>

          {form.matchTimeSlots.map((slot, index) => (
            <View key={`slot-${index}`} style={styles.scheduleSlotRow}>
              <View style={[styles.wrapperField, styles.scheduleSlotInput]}>
                <AppText style={[styles.centeredFieldLabel, !index ? null : styles.hiddenFieldLabel]}>
                  Horario
                </AppText>
                <Pressable
                  onPress={() => openTimePicker(index)}
                  style={({ pressed }) => [
                    styles.scheduleTimeButton,
                    pressed ? styles.additionalButtonPressed : null,
                  ]}
                >
                  <AppText style={[styles.scheduleTimeButtonText, !slot ? styles.scheduleTimePlaceholder : null]}>
                    {slot || "Selecciona un horario"}
                  </AppText>
                  <Ionicons color={leagueColors.primaryDark} name="time-outline" size={18} />
                </Pressable>
              </View>
              <Pressable
                disabled={
                  form.matchTimeSlots.length === 1 && form.matchDayMode !== "weekly_coordination"
                }
                onPress={() => removeTimeSlot(index)}
                style={({ pressed }) => [
                  styles.removeSlotButton,
                  form.matchTimeSlots.length === 1 && form.matchDayMode !== "weekly_coordination"
                    ? styles.removeSlotButtonDisabled
                    : null,
                  pressed && form.matchTimeSlots.length > 1 ? styles.additionalButtonPressed : null,
                ]}
              >
                <Ionicons color="#B04343" name="trash-outline" size={16} />
              </Pressable>
            </View>
          ))}

          {form.matchTimeSlots.length === 0 ? (
            <AppText style={styles.scheduleHelperText}>
              No cargaste ningun horario fijo: cada fecha se va a coordinar directamente con la
              contra.
            </AppText>
          ) : (
            <AppText style={styles.scheduleHelperText}>
              Puedes cargar entre 1 y 4 horarios. Ejemplos validos: 18:00, 19:30, 21:00.
            </AppText>
          )}
        </View>

        <View style={styles.card}>
          <AppText style={styles.sectionTitleCentered}>Duracion de la liga</AppText>
          <AppText style={styles.subsectionLabel}>Formato del fixture</AppText>
          <ChipGroup
            onChange={updateFixtureRoundMode}
            options={FIXTURE_ROUND_MODE_OPTIONS}
            value={form.fixtureRoundMode}
            wrapStyle={styles.secondaryChipGroup}
          />
          <View style={styles.compactInlineFieldRow}>
            <AppText style={styles.compactInlineFieldLabel}>
              {form.teamType === "pair"
                ? "Parejas estimadas (opcional)"
                : "Jugadores estimados (opcional)"}
            </AppText>
            <TextInput
              inputAccessoryViewID={
                Platform.OS === "ios" ? NUMERIC_KEYBOARD_ACCESSORY_ID : undefined
              }
              keyboardType="number-pad"
              maxLength={2}
              onChangeText={updateFixtureMinPlayersCount}
              placeholder={form.teamType === "pair" ? "8" : "16"}
              placeholderTextColor={colors.muted}
              style={styles.compactInlineFieldInput}
              value={form.fixtureMinPlayersCount}
            />
          </View>
          <View style={styles.compactInlineFieldRow}>
            <AppText style={styles.compactInlineFieldLabel}>Cantidad de fechas recomendadas</AppText>
            <TextInput
              inputAccessoryViewID={
                Platform.OS === "ios" ? NUMERIC_KEYBOARD_ACCESSORY_ID : undefined
              }
              keyboardType="number-pad"
              maxLength={2}
              onChangeText={(value) => updateField("fixtureDatesCount", sanitizeInteger(value).slice(0, 2))}
              placeholder="6"
              placeholderTextColor={colors.muted}
              style={styles.compactInlineFieldInput}
              value={form.fixtureDatesCount}
            />
          </View>
          <AppText style={styles.helperInlineText}>
            El numero de parejas es estimado y opcional. Las fechas se calculan automaticamente, podas ajustarlas antes de guardar.
          </AppText>
        </View>

        <View style={styles.card}>
          <AppText style={styles.sectionTitleCentered}>Valores de la liga</AppText>
          <AppText style={styles.subsectionLabel}>Inscripcion inicial</AppText>
          <ChipGroup
            onChange={(value) =>
              setForm((current) => ({
                ...current,
                registrationFeeMode: value,
                registrationFeeAmount: value === "yes" ? current.registrationFeeAmount : "",
              }))
            }
            options={REGISTRATION_FEE_OPTIONS}
            value={form.registrationFeeMode}
            wrapStyle={styles.secondaryChipGroup}
          />

          {form.registrationFeeMode === "yes" ? (
            <View style={styles.compactInlineFieldRow}>
              <AppText style={styles.compactInlineFieldLabel}>Monto de inscripcion</AppText>
              <TextInput
                inputAccessoryViewID={
                  Platform.OS === "ios" ? NUMERIC_KEYBOARD_ACCESSORY_ID : undefined
                }
                keyboardType="decimal-pad"
                onChangeText={(value) => updateField("registrationFeeAmount", sanitizeDecimal(value))}
                placeholder="0"
                placeholderTextColor={colors.muted}
                style={styles.compactInlineFieldInput}
                value={form.registrationFeeAmount}
              />
            </View>
          ) : null}

          <View style={styles.compactInlineFieldRow}>
            <AppText style={styles.compactInlineFieldLabel}>Precio por fecha por jugador</AppText>
            <TextInput
              inputAccessoryViewID={
                Platform.OS === "ios" ? NUMERIC_KEYBOARD_ACCESSORY_ID : undefined
              }
              keyboardType="decimal-pad"
              onChangeText={(value) => updateField("roundPricePerPlayer", sanitizeDecimal(value))}
              placeholder="0"
              placeholderTextColor={colors.muted}
              style={styles.compactInlineFieldInput}
              value={form.roundPricePerPlayer}
            />
          </View>
          <AppText style={styles.helperInlineText}>
            {isEditing
              ? isUsingDefaultRoundPrice
                ? "Este valor viene de Finanzas. Si lo modificas aca, se aplicara solo a esta liga."
                : "Estos importes se aplican solo a esta liga y no modifican tus valores predeterminados."
              : "Estos importes se guardan como predeterminados para tus proximas ligas."}
          </AppText>

        </View>

        <View style={styles.card}>
          <AppText style={styles.sectionTitleCentered}>Inscripciones</AppText>
          <AppText style={styles.subsectionLabel}>Aprobar inscripciones manualmente</AppText>
          <ChipGroup
            onChange={(value) => updateField("manualApprovalMode", value)}
            options={MANUAL_APPROVAL_OPTIONS}
            value={form.manualApprovalMode}
            wrapStyle={styles.secondaryChipGroup}
          />
          <AppText style={styles.helperInlineText}>
            {form.manualApprovalMode === "no"
              ? "Las inscripciones por el link publico se cargan directo, sin que las revises."
              : "Vos aceptas o rechazas cada inscripcion por el link publico antes de que quede cargada en la liga."}
          </AppText>
        </View>

        <Pressable
          onPress={() => setIsAdditionalVisible(true)}
          style={({ pressed }) => [
            styles.additionalButton,
            pressed && styles.additionalButtonPressed,
          ]}
        >
          <View style={styles.additionalButtonIcon}>
            <Ionicons color={colors.surface} name="settings-outline" size={18} />
          </View>
          <View style={styles.additionalButtonCopy}>
            <AppText style={styles.additionalButtonTitle}>
              {isEditing ? "Ajustes de esta liga" : "Configuracion Adicional de Ligas"}
            </AppText>
            <AppText style={styles.additionalButtonText}>
              {isEditing
                ? "Edita formato y puntuacion solo para esta liga."
                : "Define formato y puntuacion base para tus proximas ligas."}
            </AppText>
          </View>
          <Ionicons color={leagueColors.primaryDark} name="chevron-forward" size={18} />
        </Pressable>

        {isEditing ? (
          <View style={styles.editActionsRow}>
            <AppButton
              disabled={submitting}
              onPress={handleSubmit}
              style={styles.editActionButton}
              textStyle={styles.editActionPrimaryText}
              title={submitting ? "Guardando..." : "Guardar cambios"}
            />
            <AppButton
              disabled={submitting}
              onPress={() => navigation.goBack()}
              style={[styles.editActionButton, styles.cancelActionButton]}
              textStyle={styles.cancelActionText}
              title="Cancelar"
              variant="secondary"
            />
          </View>
        ) : (
          <AppButton
            disabled={submitting}
            onPress={handleSubmit}
            style={styles.submitButton}
            title={submitting ? "Creando liga..." : "Crear liga"}
          />
        )}
      </ScrollView>
      </KeyboardAvoidingView>
      )}

      {timePicker.target !== null ? (
        <>
          <DateTimePicker
            display={Platform.OS === "ios" ? "spinner" : "clock"}
            is24Hour
            mode="time"
            onChange={timePicker.handleChange}
            value={buildDateFromTime(timePicker.draftValue)}
          />
          {Platform.OS === "ios" ? (
            <Pressable onPress={timePicker.confirm} style={styles.timePickerDoneButton}>
              <AppText style={styles.timePickerDoneButtonText}>Listo</AppText>
            </Pressable>
          ) : null}
        </>
      ) : null}

      <FeedbackModal
        message={feedback.message}
        onClose={() => {
          const shouldGoBack =
            feedback.title === "Liga creada" || feedback.title === "Liga actualizada";
          setFeedback((current) => ({
            ...current,
            visible: false,
          }));

          if (shouldGoBack) {
            navigation.goBack();
          }
        }}
        title={feedback.title}
        tone={feedback.tone}
        visible={feedback.visible}
      />
      <OrganizerRequestModal
        mode="add-complex-request"
        onClose={() => setIsComplexRequestVisible(false)}
        onSaved={() => setIsComplexRequestVisible(false)}
        user={userData}
        visible={isComplexRequestVisible}
      />

      <Modal
        animationType="slide"
        onRequestClose={() => setIsAdditionalVisible(false)}
        transparent
        visible={isAdditionalVisible}
      >
        <View style={styles.modalOverlay}>
          <Pressable onPress={() => setIsAdditionalVisible(false)} style={styles.modalBackdrop} />
          <View style={styles.modalSheet}>
            <View style={styles.modalHandle} />
            <AppText style={styles.modalTitle}>
              {isEditing ? "Ajustes de esta liga" : "Configuracion Predeterminada"}
            </AppText>

            <ScrollView showsVerticalScrollIndicator={false}>
              <View style={styles.card}>
                <AppText style={styles.sectionTitleCentered}>Cantidad de Sets</AppText>
                <ChipGroup
                  onChange={(value) => updateField("matchFormat", value)}
                  options={MATCH_FORMAT_OPTIONS.map(({ description, ...option }) => option)}
                  value={form.matchFormat}
                />
              </View>

              {showSingleSetSettings ? (
                <View style={[styles.card, styles.compactConfigCard]}>
                  <AppText style={styles.sectionTitleCompact}>1 Solo Set</AppText>
                  <InlineNumberField
                    label="Finaliza en Puntos:"
                    keyboardType="number-pad"
                    labelStyle={styles.inlineFieldLabelCompact}
                    onChangeText={(value) =>
                      updateField("singleSetPoints", sanitizeInteger(value))
                    }
                    placeholder="6"
                    rowStyle={styles.inlineFieldRowTight}
                    value={form.singleSetPoints}
                  />
                  <View style={styles.inlineFieldRowCompact}>
                    <AppText style={styles.inlineFieldLabel}>Diferencia de 2</AppText>
                    <View style={styles.inlinePenaltyOptions}>
                      <Pressable
                        onPress={() => updateField("singleSetWinByTwo", true)}
                        style={[styles.penaltyModeChip, styles.boolChip, form.singleSetWinByTwo && styles.penaltyModeChipActive]}
                      >
                        <AppText style={[styles.penaltyModeChipText, form.singleSetWinByTwo && styles.penaltyModeChipTextActive]}>
                          Si
                        </AppText>
                      </Pressable>
                      <Pressable
                        onPress={() => updateField("singleSetWinByTwo", false)}
                        style={[styles.penaltyModeChip, styles.boolChip, !form.singleSetWinByTwo && styles.penaltyModeChipActive]}
                      >
                        <AppText style={[styles.penaltyModeChipText, !form.singleSetWinByTwo && styles.penaltyModeChipTextActive]}>
                          No
                        </AppText>
                      </Pressable>
                    </View>
                  </View>
                </View>
              ) : null}

              {showSuperTieBreakSettings ? (
                <View style={[styles.card, styles.compactConfigCard]}>
                  <AppText style={styles.sectionTitleCompact}>Super Tie Break</AppText>
                  <InlineNumberField
                    label="Finaliza en Puntos:"
                    keyboardType="number-pad"
                    labelStyle={styles.inlineFieldLabelCompact}
                    onChangeText={(value) =>
                      updateField("superTieBreakPoints", sanitizeInteger(value))
                    }
                    placeholder="10"
                    rowStyle={styles.inlineFieldRowTight}
                    value={form.superTieBreakPoints}
                  />
                  <View style={styles.inlineFieldRowCompact}>
                    <AppText style={styles.inlineFieldLabel}>Diferencia de 2</AppText>
                    <View style={styles.inlinePenaltyOptions}>
                      <Pressable
                        onPress={() => updateField("superTieBreakWinByTwo", true)}
                        style={[styles.penaltyModeChip, styles.boolChip, form.superTieBreakWinByTwo && styles.penaltyModeChipActive]}
                      >
                        <AppText style={[styles.penaltyModeChipText, form.superTieBreakWinByTwo && styles.penaltyModeChipTextActive]}>
                          Si
                        </AppText>
                      </Pressable>
                      <Pressable
                        onPress={() => updateField("superTieBreakWinByTwo", false)}
                        style={[styles.penaltyModeChip, styles.boolChip, !form.superTieBreakWinByTwo && styles.penaltyModeChipActive]}
                      >
                        <AppText style={[styles.penaltyModeChipText, !form.superTieBreakWinByTwo && styles.penaltyModeChipTextActive]}>
                          No
                        </AppText>
                      </Pressable>
                    </View>
                  </View>
                </View>
              ) : null}

              <View style={styles.card}>
                <AppText style={styles.sectionTitleCentered}>Sistema de Puntuacion</AppText>
                <InlineNumberField
                  label="Partido Ganado"
                  labelStyle={[styles.inlineFieldLabelLeft, styles.inlineFieldLabelScore]}
                  rightContent={<AppText style={styles.inlineFieldSuffix}>Puntos</AppText>}
                  inputWrapStyle={styles.inlineInputWrapScore}
                  rowStyle={styles.inlineFieldRowScore}
                  onChangeText={(value) => updateField("pointsWin", sanitizeDecimal(value))}
                  value={form.pointsWin}
                />
                <InlineNumberField
                  label={"Perdedor suma\npor set ganado"}
                  labelStyle={[styles.inlineFieldLabelLeft, styles.inlineFieldLabelScore]}
                  rightContent={<AppText style={styles.inlineFieldSuffix}>Puntos</AppText>}
                  inputWrapStyle={styles.inlineInputWrapScore}
                  rowStyle={styles.inlineFieldRowScore}
                  onChangeText={(value) => updateField("pointsLoss", sanitizeDecimal(value))}
                  placeholder="0"
                  value={form.pointsLoss}
                />
                <InlineNumberField
                  label={"Descuento si gana\nen 3 sets"}
                  labelStyle={[styles.inlineFieldLabelLeft, styles.inlineFieldLabelScore]}
                  rightContent={<AppText style={styles.inlineFieldSuffix}>Puntos</AppText>}
                  inputWrapStyle={styles.inlineInputWrapScore}
                  rowStyle={styles.inlineFieldRowScore}
                  onChangeText={(value) =>
                    updateField("threeSetWinPenalty", sanitizeDecimal(value))
                  }
                  placeholder="0"
                  value={form.threeSetWinPenalty}
                />
                <InlineNumberField
                  label={"Descuento por\nReemplazo"}
                  labelStyle={[styles.inlineFieldLabelLeft, styles.inlineFieldLabelScore]}
                  rightContent={<AppText style={styles.inlineFieldSuffix}>Puntos</AppText>}
                  inputWrapStyle={styles.inlineInputWrapScore}
                  rowStyle={styles.inlineFieldRowScore}
                  onChangeText={(value) =>
                    updateField("replacementPenalty", sanitizeDecimal(value))
                  }
                  value={form.replacementPenalty}
                />
                <View style={styles.replacementModeBlock}>
                  <AppText style={styles.replacementModeLabel}>
                    Aplicar descuento por reemplazo
                  </AppText>
                  <View style={styles.replacementModeChips}>
                    <Pressable
                      onPress={() => updateField("replacementPenaltyMode", "individual")}
                      style={[styles.replacementModeChip, form.replacementPenaltyMode === "individual" && styles.penaltyModeChipActive]}
                    >
                      <AppText style={[styles.penaltyModeChipText, form.replacementPenaltyMode === "individual" && styles.penaltyModeChipTextActive]}>
                        Individual
                      </AppText>
                    </Pressable>
                    <Pressable
                      onPress={() => updateField("replacementPenaltyMode", "pair")}
                      style={[styles.replacementModeChip, form.replacementPenaltyMode === "pair" && styles.penaltyModeChipActive]}
                    >
                      <AppText style={[styles.penaltyModeChipText, form.replacementPenaltyMode === "pair" && styles.penaltyModeChipTextActive]}>
                        Pareja
                      </AppText>
                    </Pressable>
                  </View>
                </View>
                <AppText style={styles.replacementModeHint}>
                  Individual: descuenta por cada integrante ausente. Pareja: Es indistinto si
                  falta 1 o ambos, se descuenta el mismo puntaje.
                </AppText>
                <InlineNumberField
                  label="Cupo de Remplazo"
                  keyboardType="number-pad"
                  labelStyle={[styles.inlineFieldLabelLeft, styles.inlineFieldLabelScore]}
                  rightContent={<AppText style={styles.inlineFieldSuffix}>Usos</AppText>}
                  inputWrapStyle={styles.inlineInputWrapScore}
                  rowStyle={styles.inlineFieldRowScore}
                  onChangeText={(value) => updateField("replacementQuota", sanitizeInteger(value))}
                  placeholder="0"
                  value={form.replacementQuota}
                />
                <AppText style={styles.replacementModeHint}>
                  Cantidad de reemplazos permitidos sin aplicar descuento de puntaje.
                </AppText>
                <View style={styles.publishReplacementRow}>
                  <View style={styles.publishReplacementCopy}>
                    <AppText style={styles.publishReplacementTitle}>Publicar pedidos de remplazo</AppText>
                    <AppText style={styles.publishReplacementText}>
                      Si esta activo, los jugadores veran "REMPLAZO DISPONIBLE" en ligas y podran postularse.
                    </AppText>
                  </View>
                  <Pressable
                    onPress={() =>
                      updateField("publishReplacementRequests", !form.publishReplacementRequests)
                    }
                    style={[
                      styles.publishReplacementToggle,
                      form.publishReplacementRequests ? styles.publishReplacementToggleActive : null,
                    ]}
                  >
                    <View
                      style={[
                        styles.publishReplacementKnob,
                        form.publishReplacementRequests ? styles.publishReplacementKnobActive : null,
                      ]}
                    />
                  </Pressable>
                </View>
              </View>

              <View style={styles.modalActions}>
                <Pressable
                  onPress={() => setIsAdditionalVisible(false)}
                  style={styles.modalSecondaryButton}
                >
                  <AppText style={styles.modalSecondaryButtonText}>Cerrar</AppText>
                </Pressable>
                <Pressable
                  disabled={savingAdditional}
                  onPress={handleSaveAdditionalSettings}
                  style={[
                    styles.modalPrimaryButton,
                    savingAdditional && styles.modalPrimaryButtonDisabled,
                  ]}
                >
                  <AppText style={styles.modalPrimaryButtonText}>
                    {savingAdditional
                      ? "Guardando..."
                      : isEditing
                      ? "Aplicar a esta liga"
                      : "Guardar configuracion"}
                  </AppText>
                </Pressable>
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>
      {Platform.OS === "ios" ? (
        <NumericKeyboardDoneBar nativeID={NUMERIC_KEYBOARD_ACCESSORY_ID} />
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.background,
  },
  keyboardAvoidingWrap: {
    flex: 1,
  },
  content: {
    paddingHorizontal: spacing.lg,
    paddingTop: 4,
    paddingBottom: spacing.xl + 120,
  },
  timePickerDoneButton: {
    alignItems: "center",
    backgroundColor: leagueColors.primary,
    borderRadius: 14,
    justifyContent: "center",
    marginHorizontal: spacing.lg,
    marginTop: spacing.xs,
    minHeight: 42,
  },
  timePickerDoneButtonText: {
    color: "#fff",
    fontSize: 15,
    fontFamily: "Inter_700Bold",
  },
  backgroundOrbTop: {
    position: "absolute",
    top: -40,
    right: -30,
    width: 190,
    height: 190,
    borderRadius: 999,
    backgroundColor: "rgba(31, 111, 207, 0.12)",
  },
  backgroundOrbBottom: {
    position: "absolute",
    left: -70,
    bottom: 110,
    width: 220,
    height: 220,
    borderRadius: 999,
    backgroundColor: "rgba(31, 111, 207, 0.08)",
  },
  heroCard: {
    backgroundColor: "#EAF6F1",
    borderColor: "#CDE5D8",
    borderRadius: 24,
    borderWidth: 1,
    marginBottom: spacing.md,
    padding: spacing.lg,
  },
  heroTitle: {
    color: leagueColors.primaryDark,
    fontSize: 20,
    fontFamily: "Inter_800ExtraBold",
  },
  heroText: {
    color: "#3F6458",
    fontSize: 14,
    lineHeight: 20,
    marginTop: spacing.xs,
  },
  loaderWrap: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.lg,
  },
  loaderText: {
    color: colors.muted,
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
    marginTop: spacing.sm,
  },
  card: {
    backgroundColor: colors.surface,
    borderColor: leagueColors.border,
    borderRadius: 24,
    borderWidth: 1,
    marginBottom: spacing.md,
    padding: spacing.md,
    shadowColor: leagueColors.shadow,
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.08,
    shadowRadius: 16,
    elevation: 3,
  },
  compactConfigCard: {
    paddingTop: 12,
    paddingBottom: 10,
  },
  sectionTitle: {
    color: colors.text,
    fontSize: 18,
    fontFamily: "Inter_800ExtraBold",
    marginBottom: spacing.sm,
  },
  sectionTitleCentered: {
    color: colors.text,
    fontSize: 18,
    fontFamily: "Inter_800ExtraBold",
    marginBottom: spacing.sm,
    textAlign: "center",
  },
  sectionTitleCompact: {
    color: colors.text,
    fontSize: 18,
    fontFamily: "Inter_800ExtraBold",
    marginBottom: 4,
    textAlign: "center",
  },
  subsectionTitle: {
    color: colors.text,
    fontSize: 14,
    fontFamily: "Inter_800ExtraBold",
    marginBottom: spacing.xs,
    marginTop: spacing.sm,
  },
  centeredFieldLabel: {
    textAlign: "center",
  },
  hiddenFieldLabel: {
    opacity: 0,
  },
  wrapperField: {
    flex: 1,
    marginBottom: 6,
  },
  fieldSpacing: {
    marginBottom: 0,
  },
  baseLocationInput: {
    textAlign: "center",
  },
  requestComplexButton: {
    alignItems: "center",
    backgroundColor: "#EEF7F3",
    borderColor: "#CDE5D8",
    borderRadius: 18,
    borderWidth: 1,
    flexDirection: "row",
    justifyContent: "center",
    marginTop: spacing.xs,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
  },
  requestComplexButtonPressed: {
    opacity: 0.92,
  },
  requestComplexIcon: {
    alignItems: "center",
    backgroundColor: "#D9EEE5",
    borderRadius: 999,
    height: 28,
    justifyContent: "center",
    width: 28,
  },
  requestComplexCopy: {
    marginLeft: spacing.sm,
  },
  requestComplexTitle: {
    color: leagueColors.primaryDark,
    fontSize: 14,
    fontFamily: "Inter_800ExtraBold",
  },
  chipRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.xs,
  },
  secondaryChipGroup: {
    marginTop: spacing.xs,
  },
  chip: {
    backgroundColor: colors.surfaceAlt,
    borderColor: leagueColors.border,
    borderRadius: 16,
    borderWidth: 1,
    flex: 1,
    justifyContent: "center",
    minWidth: "31%",
    minHeight: 44,
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  segmentedTrack: {
    backgroundColor: colors.surfaceAlt,
    borderColor: leagueColors.border,
    borderRadius: 14,
    borderWidth: 1,
    flexDirection: "row",
    marginTop: spacing.sm,
    padding: 4,
  },
  segmentedOption: {
    alignItems: "center",
    borderRadius: 10,
    flex: 1,
    justifyContent: "center",
    paddingVertical: 11,
  },
  segmentedOptionActive: {
    backgroundColor: leagueColors.primaryDark,
    elevation: 2,
    shadowColor: leagueColors.shadow,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 4,
  },
  segmentedText: {
    color: colors.muted,
    fontSize: 13,
    fontFamily: "Inter_700Bold",
    textAlign: "center",
  },
  segmentedTextActive: {
    color: "#FFFFFF",
  },
  radioGroup: {
    gap: spacing.xs,
    marginTop: spacing.xs,
  },
  radioCard: {
    alignItems: "center",
    backgroundColor: colors.surfaceAlt,
    borderColor: leagueColors.border,
    borderRadius: 14,
    borderWidth: 1,
    flexDirection: "row",
    paddingHorizontal: spacing.md,
    paddingVertical: 14,
  },
  radioCardActive: {
    backgroundColor: "#EAF6F1",
    borderColor: leagueColors.primary,
  },
  radioCardContent: {
    flex: 1,
  },
  radioCardLabel: {
    color: colors.text,
    fontSize: 14,
    fontFamily: "Inter_800ExtraBold",
  },
  radioCardLabelActive: {
    color: leagueColors.primaryDark,
  },
  radioCardDesc: {
    color: colors.muted,
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
    marginTop: 2,
  },
  radioCardDescActive: {
    color: leagueColors.primary,
  },
  radioCardDot: {
    alignItems: "center",
    borderColor: leagueColors.border,
    borderRadius: 999,
    borderWidth: 2,
    height: 20,
    justifyContent: "center",
    width: 20,
  },
  radioCardDotActive: {
    borderColor: leagueColors.primaryDark,
  },
  radioCardDotInner: {
    backgroundColor: leagueColors.primaryDark,
    borderRadius: 999,
    height: 10,
    width: 10,
  },
  chipActive: {
    backgroundColor: leagueColors.primaryDark,
    borderColor: leagueColors.primaryDark,
  },
  chipText: {
    color: colors.text,
    fontSize: 12,
    fontFamily: "Inter_800ExtraBold",
    lineHeight: 14,
    textAlign: "center",
  },
  chipTextActive: {
    color: "#FFFFFF",
  },
  chipIcon: {
    alignSelf: "center",
    marginBottom: 3,
  },
  chipGroupLabel: {
    color: colors.muted,
    fontSize: 11,
    fontFamily: "Inter_800ExtraBold",
    letterSpacing: 0.5,
    marginTop: spacing.md,
    marginBottom: 4,
    textTransform: "uppercase",
  },
  chipDescription: {
    color: colors.muted,
    fontSize: 11,
    lineHeight: 15,
    marginTop: 4,
  },
  chipDescriptionActive: {
    color: "rgba(255,255,255,0.75)",
  },
  sumCard: {
    marginTop: spacing.sm,
  },
  sumSelectorsRow: {
    flexDirection: "row",
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  sumField: {
    flex: 1,
  },
  helperInlineText: {
    color: colors.muted,
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
    lineHeight: 17,
    marginTop: spacing.sm,
    textAlign: "center",
  },
  mercadoPagoStatusCard: {
    backgroundColor: "#F7FAFD",
    borderColor: "#D8E4EC",
    borderRadius: 14,
    borderWidth: 1,
    marginTop: spacing.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.sm,
  },
  mercadoPagoStatusHeader: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "center",
    marginBottom: 6,
  },
  mercadoPagoStatusTitle: {
    color: colors.text,
    fontSize: 13,
    fontFamily: "Inter_800ExtraBold",
    marginLeft: 6,
  },
  mercadoPagoStatusText: {
    color: colors.muted,
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
    lineHeight: 18,
    textAlign: "center",
  },
  sumPreview: {
    backgroundColor: "#F4FAF7",
    borderColor: "#D2E8DD",
    borderRadius: 18,
    borderWidth: 1,
    marginTop: spacing.sm,
    padding: spacing.md,
  },
  sumPreviewLabel: {
    color: colors.muted,
    fontSize: 11,
    fontFamily: "Inter_800ExtraBold",
    textTransform: "uppercase",
  },
  sumPreviewValue: {
    color: leagueColors.primaryDark,
    fontSize: 16,
    fontFamily: "Inter_800ExtraBold",
    marginTop: 4,
  },
  infoCard: {
    alignItems: "center",
    backgroundColor: "#F7FBF9",
    borderColor: leagueColors.border,
    borderRadius: 18,
    borderWidth: 1,
    flexDirection: "row",
    marginTop: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  infoCardText: {
    color: colors.muted,
    flex: 1,
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
    lineHeight: 18,
    marginLeft: spacing.sm,
  },
  scoreGrid: {
    flexDirection: "row",
    gap: spacing.sm,
  },
  scoreField: {
    flex: 1,
  },
  scoreSingleField: {
    marginTop: spacing.sm,
  },
  inlineFieldRow: {
    alignItems: "center",
    flexDirection: "row",
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  inlineFieldRowTight: {
    marginTop: 6,
  },
  inlineFieldRowScore: {
    justifyContent: "flex-start",
    paddingHorizontal: 0,
  },
  inlineFieldRowCompact: {
    alignItems: "center",
    flexDirection: "row",
    gap: spacing.xs,
    marginTop: spacing.xs,
  },
  replacementModeRow: {
    alignItems: "center",
    flexDirection: "row",
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  inlineFieldLabel: {
    color: colors.text,
    flex: 1,
    fontSize: 14,
    fontFamily: "Inter_700Bold",
    lineHeight: 18,
    textAlign: "center",
  },
  inlineFieldLabelLeft: {
    textAlign: "left",
  },
  inlineFieldLabelScore: {
    flex: 0,
    width: 130,
  },
  inlineFieldLabelCompact: {
    lineHeight: 34,
  },
  inlineRightGroup: {
    alignItems: "center",
    justifyContent: "center",
  },
  inlineFieldSuffix: {
    color: colors.text,
    fontSize: 13,
    fontFamily: "Inter_700Bold",
    marginLeft: spacing.xs,
    minWidth: 48,
    textAlign: "left",
  },
  inlineInputWrap: {
    alignItems: "center",
    alignSelf: "center",
    height: 34,
    width: 112,
    justifyContent: "center",
  },
  inlineInputWrapDisabled: {
    opacity: 0.55,
  },
  inlineInputWrapScore: {
    marginLeft: 0,
  },
  inlineInputContainer: {
    marginBottom: 0,
    width: "100%",
  },
  hiddenInlineInputLabel: {
    display: "none",
  },
  inlineInput: {
    height: 34,
    width: "100%",
    paddingVertical: 0,
    textAlign: "center",
  },
  inlinePenaltyOptions: {
    flexDirection: "row",
    gap: spacing.xs,
    justifyContent: "center",
    width: 112,
  },
  replacementModeHint: {
    color: colors.muted,
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
    lineHeight: 17,
    marginTop: spacing.xs,
  },
  publishReplacementRow: {
    alignItems: "center",
    backgroundColor: "#F6FBF8",
    borderColor: leagueColors.border,
    borderRadius: 16,
    borderWidth: 1,
    flexDirection: "row",
    gap: spacing.sm,
    marginTop: spacing.sm,
    padding: spacing.sm,
  },
  publishReplacementCopy: {
    flex: 1,
  },
  publishReplacementTitle: {
    color: colors.text,
    fontSize: 13,
    fontFamily: "Inter_900Black",
  },
  publishReplacementText: {
    color: colors.muted,
    fontSize: 11,
    fontFamily: "Inter_700Bold",
    lineHeight: 16,
    marginTop: 2,
  },
  publishReplacementToggle: {
    alignItems: "center",
    backgroundColor: "#DCE5E0",
    borderRadius: 999,
    height: 28,
    justifyContent: "center",
    paddingHorizontal: 3,
    width: 50,
  },
  publishReplacementToggleActive: {
    backgroundColor: leagueColors.primary,
  },
  publishReplacementKnob: {
    alignSelf: "flex-start",
    backgroundColor: colors.surface,
    borderRadius: 999,
    height: 22,
    width: 22,
  },
  publishReplacementKnobActive: {
    alignSelf: "flex-end",
  },
  penaltyModeChip: {
    alignItems: "center",
    alignSelf: "center",
    backgroundColor: colors.surfaceAlt,
    borderColor: leagueColors.border,
    borderRadius: 14,
    borderWidth: 1,
    justifyContent: "center",
    height: 34,
    width: 112,
    paddingHorizontal: 6,
  },
  penaltyModeChipActive: {
    backgroundColor: leagueColors.primaryDark,
    borderColor: leagueColors.primaryDark,
  },
  penaltyModeChipText: {
    color: colors.text,
    fontSize: 11,
    fontFamily: "Inter_800ExtraBold",
    textAlign: "center",
  },
  penaltyModeChipTextActive: {
    color: "#FFFFFF",
  },
  boolChip: {
    width: 50,
  },
  replacementModeBlock: {
    marginTop: spacing.sm,
  },
  replacementModeLabel: {
    color: colors.text,
    fontSize: 14,
    fontFamily: "Inter_700Bold",
    marginBottom: spacing.xs,
  },
  replacementModeChips: {
    flexDirection: "row",
    gap: spacing.xs,
  },
  replacementModeChip: {
    alignItems: "center",
    alignSelf: "center",
    backgroundColor: colors.surfaceAlt,
    borderColor: leagueColors.border,
    borderRadius: 14,
    borderWidth: 1,
    justifyContent: "center",
    height: 34,
    flex: 1,
    paddingHorizontal: 6,
  },
  walkoverRow: {
    alignItems: "center",
    backgroundColor: "#FFF8E8",
    borderColor: "#F2D89C",
    borderRadius: 18,
    borderWidth: 1,
    flexDirection: "row",
    marginTop: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
  },
  walkoverTextWrap: {
    flex: 1,
    paddingRight: spacing.sm,
  },
  walkoverTitle: {
    color: "#8A5700",
    fontSize: 15,
    fontFamily: "Inter_800ExtraBold",
  },
  walkoverText: {
    color: "#8A6A2A",
    fontSize: 13,
    lineHeight: 18,
    marginTop: 3,
  },
  walkoverBadge: {
    alignItems: "center",
    backgroundColor: "#F4E1B6",
    borderRadius: 999,
    justifyContent: "center",
    minHeight: 30,
    paddingHorizontal: 10,
  },
  walkoverBadgeActive: {
    backgroundColor: "#B87407",
  },
  walkoverBadgeText: {
    color: "#8A5700",
    fontSize: 12,
    fontFamily: "Inter_800ExtraBold",
  },
  walkoverBadgeTextActive: {
    color: colors.surface,
  },
  submitButton: {
    marginTop: spacing.xs,
  },
  subsectionLabel: {
    color: colors.text,
    fontSize: 14,
    fontFamily: "Inter_800ExtraBold",
    marginTop: spacing.sm,
    textAlign: "center",
  },
  scheduleHeaderRow: {
    alignItems: "center",
    flexDirection: "column",
    justifyContent: "center",
    marginTop: spacing.sm,
    gap: spacing.xs,
  },
  compactInlineFieldRow: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "space-between",
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  compactInlineFieldLabel: {
    color: colors.text,
    flex: 1,
    fontSize: 14,
    fontFamily: "Inter_700Bold",
  },
  compactInlineFieldInput: {
    width: 54,
    minHeight: 40,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: leagueColors.border,
    backgroundColor: colors.surface,
    textAlign: "center",
    color: colors.text,
    fontSize: 15,
    fontFamily: "Inter_800ExtraBold",
    paddingVertical: 0,
  },
  addSlotButton: {
    alignItems: "center",
    backgroundColor: "#EAF6F1",
    borderColor: "#CDE5D8",
    borderRadius: 999,
    borderWidth: 1,
    flexDirection: "row",
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  addSlotButtonText: {
    color: leagueColors.primaryDark,
    fontSize: 12,
    fontFamily: "Inter_800ExtraBold",
    marginLeft: 4,
  },
  scheduleSlotRow: {
    alignItems: "flex-end",
    flexDirection: "row",
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  scheduleSlotInput: {
    flex: 1,
    marginBottom: 0,
  },
  scheduleTimeButton: {
    alignItems: "center",
    backgroundColor: colors.surface,
    borderColor: leagueColors.border,
    borderRadius: 18,
    borderWidth: 1,
    flexDirection: "row",
    justifyContent: "center",
    minHeight: 42,
    paddingHorizontal: spacing.md,
    shadowColor: leagueColors.shadow,
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.08,
    shadowRadius: 14,
    elevation: 3,
  },
  scheduleTimeButtonText: {
    color: colors.text,
    fontSize: 16,
    fontFamily: "Inter_600SemiBold",
    textAlign: "center",
  },
  scheduleTimePlaceholder: {
    color: colors.muted,
    fontFamily: "Inter_500Medium",
  },
  removeSlotButton: {
    alignItems: "center",
    backgroundColor: "#FFF1F1",
    borderColor: "#E9B4B4",
    borderRadius: 16,
    borderWidth: 1,
    height: 42,
    justifyContent: "center",
    marginBottom: 6,
    width: 42,
  },
  removeSlotButtonDisabled: {
    opacity: 0.45,
  },
  scheduleHelperText: {
    color: colors.muted,
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
    lineHeight: 18,
    marginTop: spacing.sm,
    textAlign: "center",
  },
  editActionsRow: {
    flexDirection: "row",
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  editActionButton: {
    flex: 1,
    marginBottom: 0,
    minHeight: 46,
    paddingHorizontal: spacing.sm,
    paddingVertical: 10,
  },
  editActionPrimaryText: {
    textAlign: "center",
  },
  cancelActionButton: {
    backgroundColor: "#FFF1F1",
    borderColor: "#E9B4B4",
  },
  cancelActionText: {
    color: "#B04343",
    textAlign: "center",
  },
  additionalButton: {
    alignItems: "center",
    backgroundColor: "#EAF6F1",
    borderColor: "#CDE5D8",
    borderRadius: 22,
    borderWidth: 1,
    flexDirection: "row",
    marginBottom: spacing.md,
    padding: spacing.md,
  },
  additionalButtonPressed: {
    opacity: 0.92,
  },
  additionalButtonIcon: {
    alignItems: "center",
    backgroundColor: leagueColors.primary,
    borderRadius: 14,
    height: 36,
    justifyContent: "center",
    width: 36,
  },
  additionalButtonCopy: {
    flex: 1,
    paddingHorizontal: spacing.sm,
  },
  additionalButtonTitle: {
    color: leagueColors.primaryDark,
    fontSize: 15,
    fontFamily: "Inter_800ExtraBold",
  },
  additionalButtonText: {
    color: "#48685D",
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
    lineHeight: 17,
    marginTop: 2,
  },
  modalOverlay: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: "flex-end",
  },
  modalBackdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: colors.overlay,
  },
  modalSheet: {
    backgroundColor: colors.background,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    maxHeight: "90%",
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: 64,
  },
  modalHandle: {
    alignSelf: "center",
    backgroundColor: leagueColors.border,
    borderRadius: 999,
    height: 5,
    marginBottom: spacing.md,
    width: 56,
  },
  modalTitle: {
    color: colors.text,
    fontSize: 22,
    fontFamily: "Inter_800ExtraBold",
    textAlign: "center",
  },
  modalText: {
    color: colors.muted,
    fontSize: 14,
    lineHeight: 20,
    marginTop: spacing.xs,
    marginBottom: spacing.md,
    textAlign: "center",
  },
  modalActions: {
    flexDirection: "row",
    gap: spacing.sm,
    marginTop: spacing.sm,
    paddingBottom: spacing.sm,
  },
  modalSecondaryButton: {
    alignItems: "center",
    backgroundColor: colors.surface,
    borderColor: leagueColors.border,
    borderRadius: 16,
    borderWidth: 1,
    flex: 1,
    justifyContent: "center",
    minHeight: 46,
  },
  modalSecondaryButtonText: {
    color: colors.text,
    fontSize: 14,
    fontFamily: "Inter_800ExtraBold",
  },
  modalPrimaryButton: {
    alignItems: "center",
    backgroundColor: leagueColors.primary,
    borderRadius: 16,
    flex: 1.4,
    justifyContent: "center",
    minHeight: 46,
  },
  modalPrimaryButtonDisabled: {
    opacity: 0.7,
  },
  modalPrimaryButtonText: {
    color: colors.surface,
    fontSize: 14,
    fontFamily: "Inter_800ExtraBold",
  },
});

