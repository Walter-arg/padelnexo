import {
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  OAuthProvider,
  sendEmailVerification,
  signInWithEmailAndPassword,
  signInWithCredential,
  signOut,
} from "../../services/firebaseAuth";

import { auth } from "../../services/firebaseConfig";
import { getFirebaseErrorMessage } from "./firebaseErrors";
import devLog from "../utils/devLog";

export async function registerUser(email, password) {
  try {
    return await createUserWithEmailAndPassword(auth, email, password);
  } catch (error) {
    devLog("[authService] registerUser error:", error?.code, error?.message);
    throw new Error(
      getFirebaseErrorMessage(error, "No pudimos crear tu cuenta en este momento.")
    );
  }
}

export async function loginUser(email, password) {
  try {
    return await signInWithEmailAndPassword(auth, email, password);
  } catch (error) {
    devLog("[authService] loginUser error:", error?.code, error?.message);
    throw new Error(
      getFirebaseErrorMessage(error, "No pudimos iniciar sesion en este momento.")
    );
  }
}

export async function loginWithGoogleIdToken(idToken) {
  if (!idToken) {
    throw new Error("No pudimos obtener la autorizacion de Google.");
  }

  try {
    const credential = GoogleAuthProvider.credential(idToken);
    return await signInWithCredential(auth, credential);
  } catch (error) {
    devLog("[authService] loginWithGoogleIdToken error:", error?.code, error?.message);
    throw new Error(
      getFirebaseErrorMessage(error, "No pudimos ingresar con Google en este momento.")
    );
  }
}

export async function loginWithAppleIdentityToken(identityToken) {
  if (!identityToken) {
    throw new Error("No pudimos obtener la autorizacion de Apple.");
  }

  try {
    const provider = new OAuthProvider("apple.com");
    const credential = provider.credential({ idToken: identityToken });
    return await signInWithCredential(auth, credential);
  } catch (error) {
    devLog("[authService] loginWithAppleIdentityToken error:", error?.code, error?.message);
    throw new Error(
      getFirebaseErrorMessage(error, "No pudimos ingresar con Apple en este momento.")
    );
  }
}

export async function logoutUser() {
  try {
    await signOut(auth);
  } catch (error) {
    throw new Error(
      getFirebaseErrorMessage(error, "No pudimos cerrar sesion. Intenta nuevamente.")
    );
  }
}

const RESET_PASSWORD_FUNCTION_URL =
  "https://southamerica-east1-padelnexo-7e4d5.cloudfunctions.net/sendPasswordReset";

export async function resetPassword(email) {
  try {
    const response = await fetch(RESET_PASSWORD_FUNCTION_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email }),
    });

    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      if (data?.error === "email_service_not_configured") {
        throw new Error("El servicio de email no está configurado. Contactá al administrador.");
      }
      throw new Error("No pudimos enviar el correo de recuperacion en este momento.");
    }
  } catch (error) {
    if (error?.message?.includes("configurado") || error?.message?.includes("recuperacion")) {
      throw error;
    }
    throw new Error("No pudimos enviar el correo de recuperacion. Verificá tu conexión e intentá de nuevo.");
  }
}

export async function resendVerificationEmail() {
  if (!auth.currentUser) {
    throw new Error("No hay una sesion activa.");
  }

  try {
    await sendEmailVerification(auth.currentUser);
  } catch (error) {
    devLog("[authService] resendVerificationEmail error:", error?.code, error?.message);

    if (error?.code === "auth/too-many-requests") {
      throw new Error("Espera unos minutos antes de volver a solicitarlo.");
    }

    throw new Error("No pudimos reenviar el email. Intentalo en unos instantes.");
  }
}

const LINK_VERIFIED_EMAIL_REGISTRATIONS_URL =
  "https://southamerica-east1-padelnexo-7e4d5.cloudfunctions.net/linkVerifiedEmailRegistrations";

// Vincula las inscripciones por link (torneos y ligas) que coincidan con el
// email YA VERIFICADO de la sesion actual (punto 10). Si el email todavia no
// esta verificado, el servidor responde {linked: 0} sin hacer nada - es
// seguro llamarla de mas, pensada para despues de refreshEmailVerified().
export async function linkVerifiedEmailRegistrations() {
  if (!auth.currentUser) {
    return { linked: 0 };
  }

  try {
    const idToken = await auth.currentUser.getIdToken();
    const response = await fetch(LINK_VERIFIED_EMAIL_REGISTRATIONS_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({}),
    });

    if (!response.ok) {
      return { linked: 0 };
    }

    return await response.json().catch(() => ({ linked: 0 }));
  } catch (error) {
    devLog("[authService] linkVerifiedEmailRegistrations error:", error?.message);
    return { linked: 0 };
  }
}

const HAS_PENDING_EMAIL_LINK_REGISTRATIONS_URL =
  "https://southamerica-east1-padelnexo-7e4d5.cloudfunctions.net/hasPendingEmailLinkRegistrations";

// Chequea (sin verificar el email) si el email de la cuenta actual tiene
// alguna inscripcion por link sin vincular - solo para decidir si mostrar
// el banner "verifica tu email" en la home. El servidor nunca devuelve en
// que liga/torneo ni ningun otro dato, solo este booleano.
export async function hasPendingEmailLinkRegistrations() {
  if (!auth.currentUser) {
    return false;
  }

  try {
    const idToken = await auth.currentUser.getIdToken();
    const response = await fetch(HAS_PENDING_EMAIL_LINK_REGISTRATIONS_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({}),
    });

    if (!response.ok) {
      return false;
    }

    const data = await response.json().catch(() => ({ hasPending: false }));
    return data?.hasPending === true;
  } catch (error) {
    devLog("[authService] hasPendingEmailLinkRegistrations error:", error?.message);
    return false;
  }
}

export const authService = {
  login: loginUser,
  loginWithGoogleIdToken,
  loginWithAppleIdentityToken,
  register: registerUser,
  requestPasswordReset: resetPassword,
  resetPassword,
  logout: logoutUser,
};

