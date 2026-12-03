export const colors = {
  primary: "#0B8457",
  primaryDark: "#086847",
  primaryLight: "#1FAB89",
  ball: "#A6D96A",
  ballDark: "#7FB845",
  ballText: "#244B1A",
  secondary: "#DFF4EC",
  background: "#F6FBF8",
  surface: "#FFFFFF",
  surfaceAlt: "#ECF8F2",
  text: "#173A2E",
  muted: "#5F7D72",
  border: "#CFE7DC",
  shadow: "rgba(11, 132, 87, 0.18)",
  overlay: "rgba(19, 44, 35, 0.38)",
  danger: "#D64545",
};

export const spacing = {
  xs: 8,
  sm: 12,
  md: 16,
  lg: 24,
  xl: 32,
  xxl: 40,
};

// Identidad propia de Ligas (azul), mismo rol que cada token de `colors`
// (que sigue siendo el verde de Torneos y el resto de la app). Reutiliza
// los tonos de azul ya usados sueltos en otras pantallas (#2F8FCF,
// #4A78C0, etc.) en vez de inventar un azul nuevo. colors.text/colors.muted
// y los fondos neutros NO tienen equivalente acá a proposito: el cuerpo de
// texto y los fondos no cambian, solo los acentos de marca.
export const leagueColors = {
  primary: "#2F6FCF",
  primaryDark: "#1F4F9E",
  primaryLight: "#5B9BE0",
  secondary: "#E8F0FC",
  border: "#C9DCF5",
  shadow: "rgba(31, 111, 207, 0.18)",
};

