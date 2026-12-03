import type { ReactNode } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View, type PressableStateCallbackType, type StyleProp, type ViewStyle } from 'react-native';
import { buttonStyles } from './buttonStyles';
import { AQUA } from './theme';

type AppModalProps = {
  visible: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  onSave?: () => void;
  saveLabel?: string;
  cancelLabel?: string;
  saving?: boolean;
  saveDisabled?: boolean;
};

function pressable(base: StyleProp<ViewStyle>) {
  return ({ pressed, hovered }: PressableStateCallbackType): StyleProp<ViewStyle> => [
    base,
    { cursor: 'pointer' },
    hovered ? { opacity: 0.82 } : null,
    pressed ? { opacity: 0.62 } : null,
  ];
}

/** Shared popup. Pass the title and the body; the frame stays the same everywhere. */
export function AppModal({
  visible,
  title,
  onClose,
  children,
  onSave,
  saveLabel = 'Save',
  cancelLabel = 'Cancel',
  saving = false,
  saveDisabled = false,
}: AppModalProps) {
  const showActions = typeof onSave === 'function';
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={styles.backdropClose} />
        <View style={styles.dialog}>
          <View style={styles.head}>
            <Text style={styles.title}>{title}</Text>
            {!showActions ? (
              <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={pressable(buttonStyles.secondary)}>
                <Text style={buttonStyles.secondaryText}>Close</Text>
              </Pressable>
            ) : null}
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.body} style={styles.scroll}>
            {children}
          </ScrollView>
          {showActions ? (
            <View style={styles.footer}>
              <Pressable accessibilityRole="button" accessibilityLabel={cancelLabel} disabled={saving} onPress={onClose} style={pressable([buttonStyles.secondary, saving && buttonStyles.disabled])}>
                <Text style={[buttonStyles.secondaryText, saving && buttonStyles.disabledText]}>{cancelLabel}</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={saveLabel}
                disabled={saving || saveDisabled}
                onPress={onSave}
                style={pressable([buttonStyles.primary, (saving || saveDisabled) && buttonStyles.disabled])}>
                <Text style={[buttonStyles.primaryText, (saving || saveDisabled) && buttonStyles.disabledText]}>
                  {saving ? 'Saving…' : saveLabel}
                </Text>
              </Pressable>
            </View>
          ) : null}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    alignItems: 'center',
    backgroundColor: 'rgba(27, 35, 51, 0.45)',
    flex: 1,
    justifyContent: 'center',
    minHeight: 700,
    padding: 20,
  },
  backdropClose: { bottom: 0, left: 0, position: 'absolute', right: 0, top: 0, zIndex: 1 },
  dialog: {
    backgroundColor: AQUA.card,
    borderRadius: 16,
    maxHeight: '50%',
    maxWidth: 560,
    overflow: 'hidden',
    width: '100%',
    zIndex: 2,
  },
  head: {
    alignItems: 'center',
    borderBottomColor: AQUA.line,
    borderBottomWidth: 1,
    flexDirection: 'row',
    gap: 12,
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  title: { color: AQUA.ink, flex: 1, fontSize: 18, fontWeight: '700' },
  scroll: { flexGrow: 0 },
  body: { gap: 10, padding: 16 },
  footer: {
    alignItems: 'center',
    borderTopColor: AQUA.line,
    borderTopWidth: 1,
    flexDirection: 'row',
    gap: 10,
    justifyContent: 'flex-end',
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
});
