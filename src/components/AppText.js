import { Text } from "react-native";

// Wrapper fino sobre Text de RN: limita cuanto puede crecer el texto con el
// Dynamic Type de iOS (Configuracion > Accesibilidad > Texto), que hoy no
// tiene ningun tope y rompe layouts ajustados (numeros/columnas cortados).
// Si el caller ya pasa maxFontSizeMultiplier explicito, se respeta.
const DEFAULT_MAX_FONT_SIZE_MULTIPLIER = 1.3;

export default function AppText({ maxFontSizeMultiplier, ...props }) {
  return (
    <Text
      maxFontSizeMultiplier={maxFontSizeMultiplier ?? DEFAULT_MAX_FONT_SIZE_MULTIPLIER}
      {...props}
    />
  );
}
