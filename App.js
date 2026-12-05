import "@react-native-firebase/app";
import crashlytics from "@react-native-firebase/crashlytics";
import React, { useEffect, useState } from "react";
import { NavigationContainer, createNavigationContainerRef } from "@react-navigation/native";
import { useFonts } from "expo-font";
import {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
  Inter_800ExtraBold,
  Inter_900Black,
} from "@expo-google-fonts/inter";
import * as ExpoLinking from "expo-linking";
import * as WebBrowser from "expo-web-browser";
import {
  ActivityIndicator,
  AppState,
  Linking,
  Modal,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { StatusBar } from "expo-status-bar";
import Constants from "expo-constants";
import { doc, getDoc } from "firebase/firestore";

import AppNavigator from "./src/navigation/AppNavigator";
import devLog from "./src/utils/devLog";
import { AuthProvider } from "./src/context/AuthContext";
import { colors, spacing } from "./src/config/theme";
import {
  clearPendingMercadoPagoCheckout,
  clearPendingTurnoCheckout,
  readPendingMercadoPagoCheckout,
  readPendingTurnoCheckout,
  syncLeagueMercadoPagoPayment,
  syncTournamentMercadoPagoPayment,
  syncTurnoMercadoPagoPayment,
  updatePendingMercadoPagoCheckout,
} from "./src/services/mercadoPagoCheckoutService";
import {
  clearPendingLeagueMercadoPagoAttempt,
  clearPendingLeagueMercadoPagoAttempts,
} from "./src/services/leaguesService";
import { clearPendingTournamentMercadoPagoAttempt } from "./src/services/tournamentsService";
import { cancelPendingMercadoPagoReservation } from "./src/services/turnosService";
import { configurePurchases } from "./src/services/purchasesService";
import { ensureDb } from "./services/firebaseConfig";

// Si el modulo nativo de Crashlytics no esta compilado en el binario
// instalado (por ejemplo un dev-client viejo, de antes de agregar el
// plugin, que necesita un build nuevo para incluirlo), crashlytics() tira
// o crashlytics es undefined. Esta funcion evita que eso tumbe toda la app.
function getCrashlyticsSafe() {
  try {
    if (typeof crashlytics === "function") {
      return crashlytics();
    }
  } catch (error) {
    devLog("[Crashlytics] Modulo nativo no disponible:", error?.message || error);
  }

  return null;
}

// Manda a Crashlytics los errores de JS que no pasan por React (event
// handlers, timers, codigo fuera del render) y las promesas rechazadas sin
// catch, que son la mayoria de los crashes reales en una app RN. Envuelve
// el handler default de RN en vez de reemplazarlo, para no perder el
// redbox de desarrollo ni ningun otro comportamiento nativo esperado.
getCrashlyticsSafe()
  ?.setCrashlyticsCollectionEnabled(true)
  .catch(() => {});

if (typeof ErrorUtils !== "undefined") {
  const defaultErrorHandler = ErrorUtils.getGlobalHandler();

  ErrorUtils.setGlobalHandler((error, isFatal) => {
    getCrashlyticsSafe()
      ?.recordError(error)
      .catch(() => {});
    defaultErrorHandler(error, isFatal);
  });
}

require("promise/setimmediate/rejection-tracking").enable({
  allRejections: true,
  onUnhandled: (id, error) => {
    const normalizedError = error instanceof Error ? error : new Error(String(error));
    getCrashlyticsSafe()
      ?.recordError(normalizedError)
      .catch(() => {});
  },
});

const navigationRef = createNavigationContainerRef();
let pendingCheckoutNavigation = null;
let lastCheckoutReturnHandledAt = 0;
const LEAGUE_PENDING_RECOVERY_GRACE_MS = 20000;

function buildCheckoutNavigationPayload(url = "", depth = 0) {
  if (!url || depth > 2) {
    return null;
  }

  const parsed = ExpoLinking.parse(url);
  const host = String(parsed.hostname || parsed.host || "").trim().toLowerCase();
  const path = String(parsed.path || "").trim().toLowerCase();
  const normalizedPath = path.replace(/^\/+/, "");
  const pathSegments = normalizedPath.split("/").filter(Boolean);
  const isCheckoutHost = host === "checkout";
  const isCheckoutPath = pathSegments[0] === "checkout";
  const queryParams = parsed.queryParams || {};
  const nestedUrl = String(
    queryParams.url || queryParams.redirect_uri || queryParams.redirectUrl || ""
  ).trim();

  devLog("[mercadoPagoCheckout] Deep link recibido:", {
    host,
    path,
    queryParams,
    rawUrl: String(url || ""),
  });

  if (!isCheckoutHost && !isCheckoutPath && nestedUrl) {
    return buildCheckoutNavigationPayload(nestedUrl, depth + 1);
  }

  if (!isCheckoutHost && !isCheckoutPath) {
    return null;
  }

  if (pathSegments[pathSegments.length - 1] === "oauth") {
    return null;
  }

  const status = pathSegments[pathSegments.length - 1] || "pending";

  return {
    name: "MercadoPagoReturn",
    params: {
      batchCount: Number(queryParams.batch_count || 0) || 0,
      externalReference: String(queryParams.external_reference || "").trim(),
      leagueId: String(queryParams.leagueId || "").trim(),
      pairId: String(queryParams.pairId || "").trim(),
      participantId: String(queryParams.participantId || "").trim(),
      playerId: String(queryParams.playerId || "").trim(),
      registrationId: String(queryParams.registrationId || "").trim(),
      status,
      roundId: String(queryParams.roundId || "").trim(),
      reservationId: String(
        queryParams.external_reference || queryParams.reservationId || ""
      ).trim(),
      paymentId: String(queryParams.payment_id || queryParams.collection_id || "").trim(),
      source: String(queryParams.source || "turnos").trim().toLowerCase(),
      tournamentId: String(queryParams.tournamentId || "").trim(),
    },
  };
}

async function navigateFromCheckoutUrl(url = "") {
  const payload = buildCheckoutNavigationPayload(url);

  if (!payload) {
    devLog("[mercadoPagoCheckout] Deep link ignorado:", {
      rawUrl: String(url || ""),
    });
    return false;
  }

  devLog("[mercadoPagoCheckout] Navegando retorno Checkout Pro:", payload);
  lastCheckoutReturnHandledAt = Date.now();

  if (payload?.params?.source === "leagues") {
    await updatePendingMercadoPagoCheckout({
      externalReference: String(payload?.params?.externalReference || "").trim(),
      paymentId: String(payload?.params?.paymentId || "").trim(),
      status: String(payload?.params?.status || "pending").trim().toLowerCase(),
    }).catch(() => {});

    const paymentId = String(payload?.params?.paymentId || "").trim();
    const leagueId = String(payload?.params?.leagueId || "").trim();
    const participantId = String(payload?.params?.participantId || "").trim();
    const roundId = String(payload?.params?.roundId || "").trim();

    if (paymentId && (leagueId || String(payload?.params?.externalReference || "").trim())) {
      try {
        const syncResult = await syncLeagueMercadoPagoPayment({
          batchTargets: Array.isArray(payload?.params?.batchTargets)
            ? payload.params.batchTargets
            : [],
          externalReference: String(payload?.params?.externalReference || "").trim(),
          leagueId,
          pairId: String(payload?.params?.pairId || "").trim(),
          participantId,
          paymentId,
          roundId,
        });

        const syncedStatus = String(
          syncResult?.mercadoPagoStatus || syncResult?.paymentStatus || ""
        )
          .trim()
          .toLowerCase();

        payload.params.status =
          syncedStatus === "approved" || syncedStatus === "pagado"
            ? "success"
            : ["rejected", "cancelled", "payment_issue", "failure"].includes(syncedStatus)
              ? "failure"
              : payload.params.status;
      } catch (error) {
        devLog(
          "[mercadoPagoCheckout] No pudimos sincronizar la liga inmediatamente despues del retorno:",
          error?.message || error
        );
      }
    }
  } else if (payload?.params?.source === "tournaments") {
    await updatePendingMercadoPagoCheckout({
      externalReference: String(payload?.params?.externalReference || "").trim(),
      paymentId: String(payload?.params?.paymentId || "").trim(),
      playerId: String(payload?.params?.playerId || "").trim(),
      registrationId: String(payload?.params?.registrationId || "").trim(),
      status: String(payload?.params?.status || "pending").trim().toLowerCase(),
      tournamentId: String(payload?.params?.tournamentId || "").trim(),
    }).catch(() => {});

    const paymentId = String(payload?.params?.paymentId || "").trim();
    const tournamentId = String(payload?.params?.tournamentId || "").trim();
    const registrationId = String(payload?.params?.registrationId || "").trim();
    const playerId = String(payload?.params?.playerId || "").trim();

    if (paymentId && (tournamentId || String(payload?.params?.externalReference || "").trim())) {
      try {
        const syncResult = await syncTournamentMercadoPagoPayment({
          externalReference: String(payload?.params?.externalReference || "").trim(),
          paymentId,
          playerId,
          registrationId,
          tournamentId,
        });

        const syncedStatus = String(
          syncResult?.mercadoPagoStatus || syncResult?.paymentStatus || ""
        )
          .trim()
          .toLowerCase();

        payload.params.status =
          syncedStatus === "approved"
            ? "success"
            : ["rejected", "cancelled", "failure"].includes(syncedStatus)
              ? "failure"
              : payload.params.status;
      } catch (error) {
        devLog(
          "[mercadoPagoCheckout] No pudimos sincronizar el torneo inmediatamente despues del retorno:",
          error?.message || error
        );
      }
    }
  } else if (payload?.params?.source === "turnos") {
    await updatePendingMercadoPagoCheckout({
      paymentId: String(payload?.params?.paymentId || "").trim(),
      status: String(payload?.params?.status || "pending").trim().toLowerCase(),
    }).catch(() => {});
  }

  if (Platform.OS === "ios") {
    WebBrowser.dismissBrowser().catch(() => {});
  }

  if (navigationRef.isReady()) {
    navigationRef.navigate(payload.name, payload.params);
  } else {
    pendingCheckoutNavigation = payload;
  }

  return true;
}

function buildInviteNavigationPayload(url = "") {
  if (!url) {
    return null;
  }

  const parsed = ExpoLinking.parse(url);
  const path = String(parsed.path || "").trim().toLowerCase();
  const normalizedPath = path.replace(/^\/+/, "");
  const pathSegments = normalizedPath.split("/").filter(Boolean);

  if (pathSegments[0] !== "invitar" || !pathSegments[1]) {
    return null;
  }

  if (pathSegments[1] === "torneo" && pathSegments[2]) {
    return {
      name: "TournamentRegistration",
      params: {
        tournamentId: pathSegments[2],
      },
    };
  }

  if (pathSegments[1] === "app") {
    return {
      name: "Home",
      params: {},
    };
  }

  return {
    name: "Ligas",
    params: {
      openLeagueId: pathSegments[1],
    },
  };
}

async function navigateFromInviteUrl(url = "") {
  const payload = buildInviteNavigationPayload(url);

  if (!payload) {
    return false;
  }

  devLog("[leagueInvite] Navegando a liga por invitacion:", payload);

  if (navigationRef.isReady()) {
    navigationRef.navigate(payload.name, payload.params);
  } else {
    pendingCheckoutNavigation = payload;
  }

  return true;
}

async function navigateFromAppUrl(url = "") {
  const handledCheckout = await navigateFromCheckoutUrl(url);

  if (handledCheckout) {
    return true;
  }

  return navigateFromInviteUrl(url);
}

async function recoverPendingCheckoutResult({
  trigger = "startup",
  skipIfRecentReturn = true,
} = {}) {
  if (skipIfRecentReturn && Date.now() - lastCheckoutReturnHandledAt < 5000) {
    return null;
  }

  try {
    const pendingCheckout =
      (await readPendingMercadoPagoCheckout()) || (await readPendingTurnoCheckout());

    if (!pendingCheckout?.source) {
      return null;
    }

    const createdAt = Number(pendingCheckout.createdAt || 0);
    const pendingAgeMs = createdAt ? Date.now() - createdAt : 0;
    const isStale = createdAt && Date.now() - createdAt > 1000 * 60 * 30;

    if (isStale) {
      if (pendingCheckout.source === "turnos") {
        await clearPendingTurnoCheckout().catch(() => {});
      } else {
        await clearPendingMercadoPagoCheckout().catch(() => {});
      }
      return null;
    }

    if (
      pendingCheckout.source === "leagues" &&
      !String(pendingCheckout.paymentId || "").trim()
    ) {
      const hasExternalReference = Boolean(
        String(pendingCheckout.externalReference || "").trim()
      );
      const shouldKeepWaiting =
        !hasExternalReference || pendingAgeMs < LEAGUE_PENDING_RECOVERY_GRACE_MS;

      if (!shouldKeepWaiting) {
        devLog(
          "[mercadoPagoCheckout] Intentando recuperar la liga por externalReference despues del tiempo de espera.",
          {
            hasExternalReference,
            pendingAgeMs,
            trigger,
          }
        );
      }

      if (!shouldKeepWaiting) {
        // Continuamos con la sincronizacion normal por externalReference.
      } else {
        devLog(
          "[mercadoPagoCheckout] Se omite la recuperacion automatica de liga hasta recibir el paymentId del retorno.",
          {
            hasExternalReference,
            pendingAgeMs,
            trigger,
          }
        );
        return null;
      }
    }

    devLog("[mercadoPagoCheckout] Recuperando checkout pendiente:", pendingCheckout);

    let syncedStatus = String(pendingCheckout.status || "pending").trim().toLowerCase();
    let shouldCancelReservation = false;

    try {
      const syncResult =
        pendingCheckout.source === "leagues"
          ? await syncLeagueMercadoPagoPayment({
              batchTargets: Array.isArray(pendingCheckout.batchTargets)
                ? pendingCheckout.batchTargets
                : [],
              leagueId: pendingCheckout.leagueId || "",
              externalReference: pendingCheckout.externalReference || "",
              pairId: pendingCheckout.pairId || "",
              participantId: pendingCheckout.participantId || "",
              paymentId: pendingCheckout.paymentId || "",
              roundId: pendingCheckout.roundId || "",
            })
          : pendingCheckout.source === "tournaments"
          ? await syncTournamentMercadoPagoPayment({
              externalReference: pendingCheckout.externalReference || "",
              paymentId: pendingCheckout.paymentId || "",
              playerId: pendingCheckout.playerId || "",
              registrationId: pendingCheckout.registrationId || "",
              tournamentId: pendingCheckout.tournamentId || "",
            })
          : await syncTurnoMercadoPagoPayment({
              paymentId: pendingCheckout.paymentId || "",
              reservationId: pendingCheckout.reservationId || "",
            });

      syncedStatus = String(
        syncResult?.mercadoPagoStatus || syncResult?.paymentStatus || syncedStatus
      )
        .trim()
        .toLowerCase();
    } catch (error) {
      if (error?.code === "payment_not_found" && pendingCheckout.source === "turnos") {
        shouldCancelReservation = true;
        syncedStatus = "failure";
      } else if (error?.code === "payment_not_found" && pendingCheckout.source === "tournaments") {
        await clearPendingTournamentMercadoPagoAttempt(
          pendingCheckout.tournamentId || "",
          pendingCheckout.registrationId || "",
          pendingCheckout.playerId || "",
          "payment_not_completed"
        ).catch(() => {});
        await clearPendingMercadoPagoCheckout().catch(() => {});
        syncedStatus = "failure";
      } else if (error?.code === "payment_not_found") {
        const hasPaymentId = Boolean(String(pendingCheckout.paymentId || "").trim());
        const exceededLeagueGraceWindow =
          pendingCheckout.source === "leagues" &&
          !hasPaymentId &&
          pendingAgeMs >= LEAGUE_PENDING_RECOVERY_GRACE_MS;

        syncedStatus = exceededLeagueGraceWindow ? "failure" : "pending";
        const failedSyncAttempts = Number(pendingCheckout.failedSyncAttempts || 0) + 1;

        if (pendingCheckout.source === "leagues" && exceededLeagueGraceWindow) {
          if (Array.isArray(pendingCheckout.batchTargets) && pendingCheckout.batchTargets.length > 1) {
            await clearPendingLeagueMercadoPagoAttempts(
              pendingCheckout.leagueId || "",
              pendingCheckout.batchTargets,
              "payment_not_completed"
            ).catch(() => {});
          } else {
            await clearPendingLeagueMercadoPagoAttempt(
              pendingCheckout.leagueId || "",
              pendingCheckout.roundId || "",
              pendingCheckout.participantId || "",
              "payment_not_completed"
            ).catch(() => {});
          }
          await clearPendingMercadoPagoCheckout().catch(() => {});
          devLog(
            "[mercadoPagoCheckout] No encontramos un pago real para la liga despues de varios intentos. Marcamos el checkout como no aprobado.",
            {
              leagueId: pendingCheckout.leagueId || "",
              participantId: pendingCheckout.participantId || "",
              roundId: pendingCheckout.roundId || "",
            }
          );
        } else if (pendingCheckout.source === "leagues" && failedSyncAttempts >= 2) {
          if (Array.isArray(pendingCheckout.batchTargets) && pendingCheckout.batchTargets.length > 1) {
            await clearPendingLeagueMercadoPagoAttempts(
              pendingCheckout.leagueId || "",
              pendingCheckout.batchTargets,
              "payment_not_completed"
            ).catch(() => {});
          } else {
            await clearPendingLeagueMercadoPagoAttempt(
              pendingCheckout.leagueId || "",
              pendingCheckout.roundId || "",
              pendingCheckout.participantId || "",
              "payment_not_completed"
            ).catch(() => {});
          }
          await clearPendingMercadoPagoCheckout().catch(() => {});
          devLog(
            "[mercadoPagoCheckout] No encontramos un pago real para la liga despues de varios intentos. Marcamos el checkout como no aprobado.",
            {
              leagueId: pendingCheckout.leagueId || "",
              participantId: pendingCheckout.participantId || "",
              roundId: pendingCheckout.roundId || "",
            }
          );
          syncedStatus = "failure";
        } else if (failedSyncAttempts >= 3) {
          await clearPendingMercadoPagoCheckout().catch(() => {});
          devLog("[mercadoPagoCheckout] Checkout pendiente de liga limpiado tras multiples intentos sin encontrar el pago.", {
            leagueId: pendingCheckout.leagueId || "",
            participantId: pendingCheckout.participantId || "",
            roundId: pendingCheckout.roundId || "",
          });
          return null;
        }

        if (syncedStatus !== "failure") {
          await updatePendingMercadoPagoCheckout({
            failedSyncAttempts,
          }).catch(() => {});
        }
      }

      devLog(
        "[mercadoPagoCheckout] No pudimos sincronizar automaticamente el checkout pendiente:",
        error?.message || error
      );
    }

    if (shouldCancelReservation) {
      await cancelPendingMercadoPagoReservation(
        pendingCheckout.reservationId,
        "payment_not_completed"
      ).catch(() => {});
      await clearPendingTurnoCheckout().catch(() => {});
    }

    const normalizedStatus =
      syncedStatus === "approved" || syncedStatus === "pagado"
        ? "success"
        : ["rejected", "cancelled", "payment_issue", "failure"].includes(syncedStatus)
          ? "failure"
          : "pending";

    devLog("[mercadoPagoCheckout] Resultado recuperado del checkout pendiente:", {
      normalizedStatus,
      trigger,
    });

    return {
      name: "MercadoPagoReturn",
      params: {
        batchCount: Number(pendingCheckout.batchCount || 0) || 0,
        batchTargets: Array.isArray(pendingCheckout.batchTargets)
          ? pendingCheckout.batchTargets
          : [],
        externalReference: String(pendingCheckout.externalReference || "").trim(),
        leagueId: String(pendingCheckout.leagueId || "").trim(),
        pairId: String(pendingCheckout.pairId || "").trim(),
        participantId: String(pendingCheckout.participantId || "").trim(),
        playerId: String(pendingCheckout.playerId || "").trim(),
        registrationId: String(pendingCheckout.registrationId || "").trim(),
        status: normalizedStatus,
        roundId: String(pendingCheckout.roundId || "").trim(),
        reservationId: String(pendingCheckout.reservationId || "").trim(),
        paymentId: String(pendingCheckout.paymentId || "").trim(),
        source: String(pendingCheckout.source || "turnos").trim().toLowerCase(),
        tournamentId: String(pendingCheckout.tournamentId || "").trim(),
      },
    };
  } catch (error) {
    devLog(
      "[mercadoPagoCheckout] No pudimos recuperar el checkout pendiente:",
      error?.message || error
    );
    return null;
  }
}

function isVersionLessThan(current, minimum) {
  const c = String(current || "0.0.0").split(".").map(Number);
  const m = String(minimum || "0.0.0").split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    if ((c[i] || 0) < (m[i] || 0)) return true;
    if ((c[i] || 0) > (m[i] || 0)) return false;
  }
  return false;
}

class RootErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = {
      error: null,
      info: null,
    };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    this.setState({ info });
    devLog("[RootErrorBoundary]", error, info);
    getCrashlyticsSafe()
      ?.recordError(error)
      .catch(() => {});
  }

  render() {
    if (!this.state.error) {
      return this.props.children;
    }

    if (!__DEV__) {
      return (
        <SafeAreaView style={styles.safeArea}>
          <StatusBar style="dark" />
          <View style={styles.content}>
            <View style={styles.card}>
              <Text style={styles.title}>Ups, algo salio mal</Text>
              <Text style={styles.subtitle}>
                Ocurrio un error inesperado. Intenta nuevamente en unos instantes.
              </Text>
            </View>
          </View>
        </SafeAreaView>
      );
    }

    return (
      <SafeAreaView style={styles.safeArea}>
        <StatusBar style="dark" />
        <ScrollView contentContainerStyle={styles.content}>
          <View style={styles.card}>
            <Text style={styles.title}>PadelNexo encontro un error</Text>
            <Text style={styles.subtitle}>
              Esta pantalla nos ayuda a ver exactamente que esta fallando en el build.
            </Text>

            <View style={styles.block}>
              <Text style={styles.blockLabel}>Mensaje</Text>
              <Text style={styles.blockText}>
                {String(this.state.error?.message || this.state.error || "Error desconocido")}
              </Text>
            </View>

            {this.state.error?.stack ? (
              <View style={styles.block}>
                <Text style={styles.blockLabel}>Stack</Text>
                <Text style={styles.stackText}>{String(this.state.error.stack)}</Text>
              </View>
            ) : null}

            {this.state.info?.componentStack ? (
              <View style={styles.block}>
                <Text style={styles.blockLabel}>Componente</Text>
                <Text style={styles.stackText}>{String(this.state.info.componentStack)}</Text>
              </View>
            ) : null}
          </View>
        </ScrollView>
      </SafeAreaView>
    );
  }
}

export default function App() {
  const linkingUrl = ExpoLinking.useLinkingURL();
  const [isCheckoutBootstrapping, setIsCheckoutBootstrapping] = useState(true);
  const [updateRequired, setUpdateRequired] = useState(false);
  const [updateSuggested, setUpdateSuggested] = useState(false);

  useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
    Inter_800ExtraBold,
    Inter_900Black,
  });

  useEffect(() => {
    configurePurchases();
  }, []);

  useEffect(() => {
    const checkAppVersion = async () => {
      try {
        const db = await ensureDb();
        if (!db) return;
        const snap = await getDoc(doc(db, "appConfig", "versionControl"));
        if (!snap.exists()) return;
        const data = snap.data();
        const currentVersion = Constants.expoConfig?.version || "0.0.0";
        const minVersion =
          Platform.OS === "ios" ? data?.minIosVersion : data?.minAndroidVersion;
        const latestVersion =
          Platform.OS === "ios" ? data?.latestIosVersion : data?.latestAndroidVersion;
        if (minVersion && isVersionLessThan(currentVersion, minVersion)) {
          setUpdateRequired(true);
        } else if (latestVersion && isVersionLessThan(currentVersion, latestVersion)) {
          setUpdateSuggested(true);
        }
      } catch (error) {
        devLog("[versionCheck] Error al verificar version:", error?.message || error);
      }
    };
    checkAppVersion();
  }, []);

  const storeUrl =
    Platform.OS === "ios"
      ? "https://apps.apple.com/us/app/padel-nexo/id6819523991"
      : "https://play.google.com/store/apps/details?id=com.padelnexo.app";
  const storeName = Platform.OS === "ios" ? "App Store" : "Google Play";

  useEffect(() => {
    let isMounted = true;

    const handleUrlEvent = ({ url }) => {
      navigateFromAppUrl(String(url || "")).catch(() => {});
    };

    const bootstrapCheckoutReturn = async () => {
      try {
        const initialUrl = await Linking.getInitialURL().catch(() => "");
        const handledInitialUrl = initialUrl
          ? await navigateFromAppUrl(String(initialUrl || ""))
          : false;

        if (!handledInitialUrl) {
          const recoveredPayload = await recoverPendingCheckoutResult({
            trigger: "startup",
            skipIfRecentReturn: false,
          });

          if (recoveredPayload) {
            if (navigationRef.isReady()) {
              navigationRef.navigate(recoveredPayload.name, recoveredPayload.params);
            } else {
              pendingCheckoutNavigation = recoveredPayload;
            }
          }
        }
      } finally {
        if (isMounted) {
          setIsCheckoutBootstrapping(false);
        }
      }
    };

    bootstrapCheckoutReturn();

    const subscription = Linking.addEventListener("url", handleUrlEvent);

    return () => {
      isMounted = false;
      subscription.remove();
    };
  }, []);

  useEffect(() => {
    if (!linkingUrl) {
      return;
    }

    devLog("[mercadoPagoCheckout] useLinkingURL detecto:", linkingUrl);
    navigateFromAppUrl(String(linkingUrl || "")).catch(() => {});
  }, [linkingUrl]);

  useEffect(() => {
    let recoveryTimeoutId = null;

    const scheduleRecovery = (trigger = "app_active") => {
      if (recoveryTimeoutId) {
        clearTimeout(recoveryTimeoutId);
      }

      recoveryTimeoutId = setTimeout(async () => {
        const payload = await recoverPendingCheckoutResult({ trigger });

        if (!payload) {
          return;
        }

        if (navigationRef.isReady()) {
          navigationRef.navigate(payload.name, payload.params);
        } else {
          pendingCheckoutNavigation = payload;
        }
      }, 450);
    };

    const appStateSubscription = AppState.addEventListener("change", (nextState) => {
      if (nextState === "active" && !isCheckoutBootstrapping) {
        scheduleRecovery("app_active");
      }
    });

    return () => {
      if (recoveryTimeoutId) {
        clearTimeout(recoveryTimeoutId);
      }
      appStateSubscription.remove();
    };
  }, [isCheckoutBootstrapping]);

  return (
    <RootErrorBoundary>
      <Modal animationType="fade" transparent visible={updateSuggested && !updateRequired}>
        <View style={styles.updateOverlay}>
          <View style={styles.updateCard}>
            <Text style={styles.updateTitle}>Hay una nueva versión</Text>
            <Text style={styles.updateMessage}>
              Hay una versión más reciente de PadelNexo disponible en {storeName} con mejoras y correcciones.
            </Text>
            <Pressable
              onPress={() => Linking.openURL(storeUrl)}
              style={styles.updateButton}
            >
              <Text style={styles.updateButtonText}>Actualizar</Text>
            </Pressable>
            <Pressable onPress={() => setUpdateSuggested(false)} style={styles.updateSkipButton}>
              <Text style={styles.updateSkipButtonText}>Ahora no</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
      <Modal animationType="fade" transparent visible={updateRequired}>
        <View style={styles.updateOverlay}>
          <View style={styles.updateCard}>
            <Text style={styles.updateTitle}>Actualización requerida</Text>
            <Text style={styles.updateMessage}>
              Esta versión de PadelNexo ya no está soportada. Actualizá la app desde {storeName} para seguir usando PadelNexo.
            </Text>
            <Pressable
              onPress={() => Linking.openURL(storeUrl)}
              style={styles.updateButton}
            >
              <Text style={styles.updateButtonText}>Ir a {storeName}</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
      <AuthProvider>
        <NavigationContainer
          ref={navigationRef}
          onReady={() => {
            if (pendingCheckoutNavigation) {
              navigationRef.navigate(
                pendingCheckoutNavigation.name,
                pendingCheckoutNavigation.params
              );
              pendingCheckoutNavigation = null;
            }
          }}
        >
          <StatusBar style="dark" />
          <AppNavigator />
          {isCheckoutBootstrapping ? (
            <View pointerEvents="none" style={styles.checkoutBootstrapOverlay}>
              <View style={styles.checkoutBootstrapCard}>
                <ActivityIndicator color={colors.primaryDark} size="small" />
                <Text style={styles.checkoutBootstrapText}>Retomando el pago...</Text>
              </View>
            </View>
          ) : null}
        </NavigationContainer>
      </AuthProvider>
    </RootErrorBoundary>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    flexGrow: 1,
    justifyContent: "center",
    padding: spacing.lg,
  },
  card: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderRadius: 16,
    borderWidth: 1,
    padding: spacing.lg,
  },
  title: {
    color: colors.text,
    fontSize: 22,
    fontWeight: "800",
  },
  subtitle: {
    color: colors.muted,
    fontSize: 14,
    lineHeight: 20,
    marginTop: spacing.sm,
  },
  block: {
    marginTop: spacing.lg,
  },
  checkoutBootstrapOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: "center",
    backgroundColor: "rgba(244, 246, 248, 0.92)",
    justifyContent: "center",
    padding: spacing.lg,
  },
  checkoutBootstrapCard: {
    alignItems: "center",
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderRadius: 18,
    borderWidth: 1,
    flexDirection: "row",
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  checkoutBootstrapText: {
    color: colors.text,
    fontSize: 14,
    fontWeight: "800",
  },
  blockLabel: {
    color: colors.primaryDark,
    fontSize: 13,
    fontWeight: "800",
    marginBottom: spacing.xs,
    textTransform: "uppercase",
  },
  blockText: {
    color: colors.text,
    fontSize: 15,
    lineHeight: 22,
  },
  stackText: {
    color: colors.text,
    fontSize: 12,
    lineHeight: 18,
  },
  updateOverlay: {
    alignItems: "center",
    backgroundColor: "rgba(0,0,0,0.7)",
    flex: 1,
    justifyContent: "center",
    padding: spacing.lg,
  },
  updateCard: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderRadius: 20,
    borderWidth: 1,
    padding: spacing.lg,
    width: "100%",
  },
  updateTitle: {
    color: colors.text,
    fontSize: 20,
    fontWeight: "900",
    marginBottom: spacing.sm,
    textAlign: "center",
  },
  updateMessage: {
    color: colors.muted,
    fontSize: 15,
    lineHeight: 22,
    marginBottom: spacing.lg,
    textAlign: "center",
  },
  updateButton: {
    alignItems: "center",
    backgroundColor: colors.primary,
    borderRadius: 12,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  updateButtonText: {
    color: "#fff",
    fontSize: 16,
    fontWeight: "800",
  },
  updateSkipButton: {
    alignItems: "center",
    marginTop: spacing.sm,
    paddingVertical: spacing.sm,
  },
  updateSkipButtonText: {
    color: colors.muted,
    fontSize: 14,
    fontWeight: "600",
  },
});
