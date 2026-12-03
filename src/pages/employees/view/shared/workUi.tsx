import { Pressable, StyleSheet, Text, TextInput, View, type PressableStateCallbackType, type StyleProp, type ViewStyle } from 'react-native';
import { buttonStyles } from '../../../../shared/buttonStyles';
import { AQUA } from '../../../../shared/theme';

/** Hover lightens the button. A click darkens it until the press ends. */
export function indicated(base: StyleProp<ViewStyle>) {
  return ({ pressed, hovered }: PressableStateCallbackType): StyleProp<ViewStyle> => [
    base,
    { cursor: 'pointer' },
    hovered ? { opacity: 0.82 } : null,
    pressed ? { opacity: 0.62 } : null,
  ];
}

export function WorkTitle({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <View>
      <Text style={workStyles.title}>{title}</Text>
      <Text style={workStyles.meta}>{subtitle}</Text>
    </View>
  );
}

export function WorkField({ label, value, placeholder, onChangeText }: { label: string; value: string; placeholder?: string; onChangeText: (value: string) => void }) {
  return (
    <View style={workStyles.field}>
      <Text style={workStyles.label}>{label}</Text>
      <TextInput accessibilityLabel={label} value={value} placeholder={placeholder} placeholderTextColor="#737373" onChangeText={onChangeText} style={workStyles.input} />
    </View>
  );
}

export function WorkButton({ label, onPress, primary = false }: { label: string; onPress: () => void; primary?: boolean }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={indicated(primary ? buttonStyles.primary : buttonStyles.secondary)}>
      <Text style={primary ? buttonStyles.primaryText : buttonStyles.secondaryText}>{label}</Text>
    </Pressable>
  );
}

export const workStyles = StyleSheet.create({
  content: { gap: 12, paddingBottom: 28 },
  title: { color: AQUA.ink, fontSize: 24, fontWeight: '700' },
  section: { color: '#111111', fontSize: 16, fontWeight: '700' },
  meta: { color: '#333333', fontSize: 13, lineHeight: 18 },
  error: { color: '#9f1d1d', fontSize: 14, lineHeight: 20 },
  card: { backgroundColor: '#ffffff', borderColor: AQUA.line, borderRadius: 16, borderWidth: 1, gap: 8, padding: 12 },
  row: { alignItems: 'center', flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  field: { gap: 4, minWidth: 140 },
  label: { color: '#111111', fontSize: 13, fontWeight: '700' },
  input: { backgroundColor: '#ffffff', borderColor: '#d7dee8', borderRadius: 12, borderWidth: 1, color: '#111111', fontSize: 15, minHeight: 46, minWidth: 180, paddingHorizontal: 12 },
  link: { color: '#1d4ed8', fontWeight: '700', textDecorationLine: 'underline' },
  cell: { color: '#111111', fontSize: 13 },
  chip: { backgroundColor: '#f3f4f6', borderRadius: 10, paddingHorizontal: 8, paddingVertical: 4 },
  chipText: { color: '#111111', fontWeight: '700' },
});
