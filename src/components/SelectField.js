import { Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";

import AppText from "./AppText";
import { colors, spacing } from "../config/theme";

export default function SelectField({
  label,
  value,
  placeholder,
  options,
  visible,
  onOpen,
  onClose,
  onSelect,
  containerStyle,
  fieldStyle,
  labelStyle,
  renderModalFooter,
  // TEMPORAL: iOS no puede presentar un <Modal> nativo arriba de otro ya
  // abierto (queda invisible). Cuando este SelectField se usa DENTRO de otro
  // modal ya abierto, pasar embedded para que se dibuje como una vista
  // superpuesta en vez de un Modal propio.
  embedded = false,
  // Cuando el campo esta dentro de un ScrollView (formularios largos), la
  // superposicion embedded queda atrapada dentro del contenido scrolleable
  // en vez de cubrir toda la pantalla visible. Para esos casos, renderizar
  // el campo (onlyTrigger) dentro del ScrollView, y la superposicion
  // (onlyOverlay) una sola vez afuera del ScrollView, con los mismos props.
  onlyTrigger = false,
  onlyOverlay = false,
}) {
  const selectedOption = options.find((option) => option.value === value);
  const displayValue = selectedOption?.label || value || placeholder;

  const optionsList = (
    <View style={styles.modalOverlay}>
      <Pressable onPress={onClose} style={styles.modalBackdrop} />
      <View style={styles.modalCard}>
        <AppText style={styles.modalTitle}>{label}</AppText>
        <ScrollView showsVerticalScrollIndicator={false}>
          {options.map((option) => {
            const isSelected = option.value === value;

            return (
              <Pressable
                key={option.value}
                onPress={() => {
                  onSelect(option.value);
                  onClose();
                }}
                style={[styles.optionRow, isSelected && styles.optionRowSelected]}
              >
                <AppText
                  style={[styles.optionText, isSelected && styles.optionTextSelected]}
                >
                  {option.label}
                </AppText>
              </Pressable>
            );
          })}
          {renderModalFooter ? (
            <View style={styles.modalFooter}>{renderModalFooter()}</View>
          ) : null}
        </ScrollView>
      </View>
    </View>
  );

  const trigger = (
    <View style={[styles.wrapper, containerStyle]}>
      {label ? <AppText style={[styles.label, labelStyle]}>{label}</AppText> : null}
      <Pressable onPress={onOpen} style={[styles.field, fieldStyle]}>
        <AppText style={[styles.value, !selectedOption && styles.placeholder]}>
          {displayValue}
        </AppText>
        <AppText style={styles.chevron}>+</AppText>
      </Pressable>
    </View>
  );

  if (onlyOverlay) {
    return visible ? optionsList : null;
  }

  if (onlyTrigger) {
    return trigger;
  }

  return (
    <>
      {trigger}

      {embedded
        ? (visible ? optionsList : null)
        : (
          <Modal animationType="fade" transparent visible={visible}>
            {optionsList}
          </Modal>
        )}
    </>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    marginBottom: 6,
  },
  label: {
    color: colors.text,
    fontSize: 15,
    fontWeight: "700",
    marginBottom: 2,
  },
  field: {
    alignItems: "center",
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderRadius: 18,
    borderWidth: 1,
    flexDirection: "row",
    justifyContent: "space-between",
    minHeight: 42,
    paddingHorizontal: spacing.md,
    shadowColor: colors.shadow,
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.08,
    shadowRadius: 14,
    elevation: 3,
  },
  value: {
    color: colors.text,
    flex: 1,
    fontSize: 16,
    fontWeight: "600",
    lineHeight: 20,
  },
  placeholder: {
    color: colors.muted,
    fontWeight: "500",
  },
  chevron: {
    color: colors.primary,
    fontSize: 22,
    fontWeight: "700",
    marginLeft: spacing.sm,
    transform: [{ rotate: "45deg" }],
  },
  modalOverlay: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: "flex-end",
  },
  modalBackdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: colors.overlay,
  },
  modalCard: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    maxHeight: "65%",
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    paddingBottom: spacing.xl,
  },
  modalTitle: {
    color: colors.text,
    fontSize: 22,
    fontWeight: "800",
    marginBottom: spacing.md,
    textAlign: "center",
  },
  optionRow: {
    backgroundColor: colors.surfaceAlt,
    borderRadius: 16,
    marginBottom: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
  },
  optionRowSelected: {
    backgroundColor: colors.secondary,
    borderColor: colors.primary,
    borderWidth: 1,
  },
  optionText: {
    color: colors.text,
    fontSize: 16,
    fontWeight: "600",
  },
  optionTextSelected: {
    color: colors.primaryDark,
  },
  modalFooter: {
    paddingTop: spacing.xs,
  },
});

