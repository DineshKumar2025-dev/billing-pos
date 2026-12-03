import { StyleSheet } from 'react-native';
import { AQUA } from './theme';

/**
 * Shared button styles.
 * Add a new button here, then use buttonStyles.name on the Pressable
 * and buttonStyles.nameText on its label.
 */
export const buttonStyles = StyleSheet.create({
  row: { alignItems: 'center', flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  

  // Primary button
  primary: {
    alignSelf: 'flex-start',
    backgroundColor: '#2563EB',
    borderColor: '#2563EB',
    borderWidth: 1,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
    minHeight: 44,
    paddingHorizontal: 18,
    paddingVertical: 10,
    elevation: 2,
  },
  primaryText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
    letterSpacing: 0.2,
  },

  // Secondary button
  secondary: {
    alignSelf: 'flex-start',
    backgroundColor: '#FFFFFF',
    borderColor: '#CBD5E1',
    borderWidth: 1,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
    minHeight: 42,
    paddingHorizontal: 16,
    paddingVertical: 9,
  },
  secondaryText: {
    color: '#334155',
    fontSize: 14,
    fontWeight: '600',
  },

  // Soft / tertiary button
  soft: {
    alignSelf: 'flex-start',
    backgroundColor: '#EFF6FF',
    borderColor: '#DBEAFE',
    borderWidth: 1,
    borderRadius: 9,
    justifyContent: 'center',
    alignItems: 'center',
    minHeight: 36,
    paddingHorizontal: 13,
    paddingVertical: 8,
  },
  softText: {
    color: '#1D4ED8',
    fontSize: 13,
    fontWeight: '600',
  },

  // Danger button
  danger: {
    alignSelf: 'flex-start',
    backgroundColor: '#FEF2F2',
    borderColor: '#FECACA',
    borderWidth: 1,
    borderRadius: 9,
    justifyContent: 'center',
    alignItems: 'center',
    minHeight: 36,
    paddingHorizontal: 13,
    paddingVertical: 8,
  },
  dangerText: {
    color: '#B91C1C',
    fontSize: 13,
    fontWeight: '600',
  },

  // Success button
  good: {
    alignSelf: 'flex-start',
    backgroundColor: '#ECFDF5',
    borderColor: '#A7F3D0',
    borderWidth: 1,
    borderRadius: 9,
    justifyContent: 'center',
    alignItems: 'center',
    minHeight: 36,
    paddingHorizontal: 13,
    paddingVertical: 8,
  },
  goodText: {
    color: '#047857',
    fontSize: 13,
    fontWeight: '600',
  },

  // Selected state
  selected: {
    backgroundColor: '#1D4ED8',
    borderColor: '#1D4ED8',
  },
  selectedText: {
    color: '#FFFFFF',
    fontWeight: '700',
  },

  // Disabled state
  disabled: {
    backgroundColor: '#E2E8F0',
    borderColor: '#E2E8F0',
    opacity: 0.65,
  },
  disabledText: {
    color: '#94A3B8',
  },

});
