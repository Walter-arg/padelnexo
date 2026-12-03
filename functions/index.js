const { setGlobalOptions } = require("firebase-functions/v2");
const { onRequest } = require("firebase-functions/v2/https");
const { onSchedule } = require("firebase-functions/v2/scheduler");
const v1 = require("firebase-functions/v1");

setGlobalOptions({
  maxInstances: 10,
  region: "southamerica-east1",
});

function lazyOnRequest(modulePath, exportName, options = { invoker: "public" }) {
  return onRequest(options, async (req, res) => {
    const moduleExports = require(modulePath);
    const handler = moduleExports?.[exportName];

    if (typeof handler !== "function") {
      res.status(500).json({
        error: `handler_not_found:${exportName}`,
      });
      return;
    }

    return handler(req, res);
  });
}

exports.sendOrganizerBroadcast = lazyOnRequest("./sendOrganizerBroadcast", "sendOrganizerBroadcast");

exports.mercadoPagoCreateLeaguePreference = lazyOnRequest(
  "./mercadoPagoCheckoutPro",
  "mercadoPagoCreateLeaguePreference"
);
exports.mercadoPagoCreateTournamentPreference = lazyOnRequest(
  "./mercadoPagoCheckoutPro",
  "mercadoPagoCreateTournamentPreference"
);
exports.mercadoPagoCreateTurnoPreference = lazyOnRequest(
  "./mercadoPagoCheckoutPro",
  "mercadoPagoCreateTurnoPreference"
);
exports.mercadoPagoSyncLeaguePayment = lazyOnRequest(
  "./mercadoPagoCheckoutPro",
  "mercadoPagoSyncLeaguePayment"
);
exports.mercadoPagoSyncTournamentPayment = lazyOnRequest(
  "./mercadoPagoCheckoutPro",
  "mercadoPagoSyncTournamentPayment"
);
exports.mercadoPagoSyncTurnoPayment = lazyOnRequest(
  "./mercadoPagoCheckoutPro",
  "mercadoPagoSyncTurnoPayment"
);
exports.mercadoPagoWebhook = lazyOnRequest("./mercadoPagoCheckoutPro", "mercadoPagoWebhook");

// Inscripcion publica a torneos via link, sin login (una tercera via junto a
// la del organizador y la del jugador logueado desde la app).
exports.getPublicTournamentInfo = lazyOnRequest(
  "./publicTournamentRegistration",
  "getPublicTournamentInfo"
);
exports.submitPublicTournamentRegistration = lazyOnRequest(
  "./publicTournamentRegistration",
  "submitPublicTournamentRegistration"
);

// Inscripcion publica a ligas via link, sin login (mismo patron que la de
// torneos arriba).
exports.getPublicLeagueInfo = lazyOnRequest("./publicLeagueRegistration", "getPublicLeagueInfo");
exports.submitPublicLeagueRegistration = lazyOnRequest(
  "./publicLeagueRegistration",
  "submitPublicLeagueRegistration"
);

// Vincula inscripciones por link (torneos y ligas) a la cuenta de la app
// del usuario logueado, cuando su email ya esta verificado (punto 10).
// Requiere login (Authorization: Bearer <idToken>), a diferencia de las de
// arriba.
exports.linkVerifiedEmailRegistrations = lazyOnRequest(
  "./linkVerifiedEmailRegistrations",
  "linkVerifiedEmailRegistrations"
);

// Solo responde si/no (nunca en que liga/torneo), para decidir si mostrar
// el banner de "verifica tu email" en la home antes de verificar nada.
exports.hasPendingEmailLinkRegistrations = lazyOnRequest(
  "./linkVerifiedEmailRegistrations",
  "hasPendingEmailLinkRegistrations"
);

// Permite que la web dispare el mismo aviso push al telefono que la app ya
// dispara al mandar un mensaje interno (la web no tiene el token push).
exports.sendPushNotification = lazyOnRequest("./sendPushNotification", "sendPushNotification");

// Ranking de torneos por organizador, consultable sin login (para el link
// publico que el organizador comparte).
exports.getPublicOrganizerRanking = lazyOnRequest(
  "./publicTournamentRanking",
  "getPublicOrganizerRanking"
);

// Recibe los eventos de suscripcion de RevenueCat (compra, renovacion,
// vencimiento) y sincroniza plan/planStatus en Firestore. El Authorization
// header se valida contra el secreto configurado como "Authorization" en el
// webhook del dashboard de RevenueCat.
exports.revenueCatWebhook = lazyOnRequest("./revenueCatWebhook", "revenueCatWebhook", {
  invoker: "public",
  secrets: ["REVENUECAT_WEBHOOK_AUTH"],
});

// OAuth queda desacoplado del flujo actual de Checkout Pro.
exports.mercadoPagoOAuthStart = lazyOnRequest("./mercadoPagoOAuth", "mercadoPagoOAuthStart");
exports.mercadoPagoOAuthRedirect = lazyOnRequest("./mercadoPagoOAuth", "mercadoPagoOAuthRedirect");
exports.mercadoPagoOAuthComplete = lazyOnRequest("./mercadoPagoOAuth", "mercadoPagoOAuthComplete");

exports.sendPasswordReset = lazyOnRequest("./sendPasswordReset", "sendPasswordReset", {
  invoker: "public",
  secrets: ["RESEND_API_KEY"],
});

// Acciones administrativas: requieren token de Firebase Auth verificado en el
// servidor (Authorization: Bearer <idToken>) y que quien llama sea admin.
// El cliente ya no puede escribir estos campos directamente via Firestore.
exports.grantAdminAccess = lazyOnRequest("./adminActions", "grantAdminAccess");
exports.revokeAdminAccess = lazyOnRequest("./adminActions", "revokeAdminAccess");
exports.revokeOrganizerAccess = lazyOnRequest("./adminActions", "revokeOrganizerAccess");
exports.grantOrganizerAccess = lazyOnRequest("./adminActions", "grantOrganizerAccess", {
  invoker: "public",
  secrets: ["RESEND_API_KEY"],
});
exports.blockUserAccount = lazyOnRequest("./adminActions", "blockUserAccount");
exports.restoreUserAccount = lazyOnRequest("./adminActions", "restoreUserAccount");
exports.deleteUserAccount = lazyOnRequest("./adminActions", "deleteUserAccount");
exports.assignOrganizerPlan = lazyOnRequest("./adminActions", "assignOrganizerPlan", {
  invoker: "public",
  secrets: ["RESEND_API_KEY"],
});
exports.revokeOrganizerPlan = lazyOnRequest("./adminActions", "revokeOrganizerPlan");
exports.updateUserProfileAsAdmin = lazyOnRequest("./adminActions", "updateUserProfileAsAdmin");
exports.archiveLeagueAsAdmin = lazyOnRequest("./adminActions", "archiveLeagueAsAdmin");
exports.restoreLeagueAsAdmin = lazyOnRequest("./adminActions", "restoreLeagueAsAdmin");
exports.cancelTournamentAsAdmin = lazyOnRequest("./adminActions", "cancelTournamentAsAdmin");
exports.restoreTournamentAsAdmin = lazyOnRequest("./adminActions", "restoreTournamentAsAdmin");
exports.approveOrganizerRequest = lazyOnRequest("./adminActions", "approveOrganizerRequest", {
  invoker: "public",
  secrets: ["RESEND_API_KEY"],
});
exports.rejectOrganizerRequest = lazyOnRequest("./adminActions", "rejectOrganizerRequest");
exports.deleteOrganizerRequest = lazyOnRequest("./adminActions", "deleteOrganizerRequest");
exports.approveComplexRequest = lazyOnRequest("./adminActions", "approveComplexRequest");
exports.deleteComplexRequestAsAdmin = lazyOnRequest(
  "./adminActions",
  "deleteComplexRequestAsAdmin"
);
exports.listAdminUsersData = lazyOnRequest("./adminActions", "listAdminUsersData");

// Autoeliminacion de cuenta: solo exige un ID token valido (no admin), el
// propio caller es el que se borra a si mismo.
exports.deleteOwnAccount = lazyOnRequest("./accountActions", "deleteOwnAccount");

// Revisa una vez por dia los planes de organizador: pasa a "expired" los
// que ya vencieron, y avisa por email a los que vencen en menos de 3 dias.
exports.checkPlanExpirations = onSchedule(
  {
    schedule: "every day 09:00",
    timeZone: "America/Argentina/Buenos_Aires",
    secrets: ["RESEND_API_KEY"],
  },
  async () => {
    const { checkPlanExpirationsHandler } = require("./checkPlanExpirations");
    await checkPlanExpirationsHandler();
  }
);

exports.sendWelcomeEmail = v1
  .runWith({ secrets: ["RESEND_API_KEY"] })
  .auth.user()
  .onCreate(async (user) => {
    const { sendWelcomeEmail } = require("./sendWelcomeEmail");
    return sendWelcomeEmail({
      email: user.email,
      displayName: user.displayName || "",
      uid: user.uid,
    });
  });
