// Antes, cualquier error de Firestore se mostraba tal cual
// (error?.message) en el modal de feedback - para un "permission-denied"
// (regla de seguridad que rechaza la escritura) eso le mostraba al
// organizador/admin un mensaje tecnico en ingles sin sentido para el
// ("Missing or insufficient permissions."). Esta funcion traduce los
// codigos de error mas comunes a un mensaje entendible; el error real
// (error?.code, error?.message) tiene que seguir logueandose aparte
// (console.error) en el catch que la usa, para poder diagnosticarlo.
//
// Puro: no importa React Native ni Firestore, para poder testearlo con
// node --test.
export function getFriendlyFirestoreErrorMessage(error, options = {}) {
  const {
    permissionDeniedMessage = "No tenes permiso para hacer este cambio.",
    fallbackMessage = "Intenta nuevamente en unos instantes.",
  } = options;

  if (error?.code === "permission-denied") {
    return permissionDeniedMessage;
  }

  return error?.message || fallbackMessage;
}
