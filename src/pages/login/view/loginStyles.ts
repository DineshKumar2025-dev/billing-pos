import { Platform, StyleSheet } from 'react-native';

export const loginColors = {
  background: '#1A1A1A',
  panelText: '#FFFFFF',
  accent: '#111111',
  muted: '#A3A3A3',
  card: '#FFFFFF',
  cardText: '#1A1A1A',
  cardMuted: '#6B7280',
  input: '#F3F4F6',
  inputBorder: '#E5E7EB',
  placeholder: '#9CA3AF',
  button: '#111111',
  link: '#111111',
};

export const lightColors = {
  background: '#F3F5F8',
  card: '#FFFFFF',
  text: '#172033',
  muted: '#5C6B80',
  input: '#FFFFFF',
  border: '#D5DCE6',
  placeholder: '#8B97A8',
  button: '#111111',
};

export const darkColors = {
  background: '#10141A',
  card: '#1B212B',
  text: '#F4F7FB',
  muted: '#A8B3C2',
  input: '#121820',
  border: '#2C3644',
  placeholder: '#7E8B9C',
  button: '#111111',
};

export const loginStyles = StyleSheet.create({
  screen: {
    backgroundColor: loginColors.background,
    flex: 1,
  },
  content: {
    flex: 1,
    flexDirection: 'row',
  },
  contentStacked: {
    flexDirection: 'column',
  },
  leftPanel: {
    flex: 1,
    justifyContent: 'space-between',
    paddingHorizontal: 56,
    paddingVertical: 48,
  },
  leftPanelCompact: {
    flexGrow: 0,
    paddingBottom: 24,
    paddingHorizontal: 24,
    paddingTop: 32,
  },
  brandRow: {
    alignItems: 'center',
    flexDirection: 'row',
  },
  brandMark: {
    alignItems: 'center',
    borderColor: '#FFFFFF',
    borderRadius: 4,
    borderWidth: 2,
    height: 28,
    justifyContent: 'center',
    marginRight: 10,
    width: 28,
  },
  brandMarkInner: {
    backgroundColor: '#FFFFFF',
    height: 10,
    width: 10,
  },
  brandName: {
    color: loginColors.panelText,
    fontSize: 20,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  heroBlock: {
    maxWidth: 460,
  },
  heroTitle: {
    color: loginColors.panelText,
    fontSize: 42,
    fontWeight: '700',
    lineHeight: 52,
  },
  heroAccent: {
    color: loginColors.accent,
  },
  heroSubtitle: {
    color: loginColors.muted,
    fontSize: 15,
    lineHeight: 24,
    marginTop: 18,
    maxWidth: 420,
  },
  helpBlock: {
    maxWidth: 420,
  },
  helpTitle: {
    color: loginColors.panelText,
    fontSize: 14,
    fontWeight: '600',
    marginBottom: 8,
  },
  helpText: {
    color: loginColors.muted,
    fontSize: 13,
    lineHeight: 20,
  },
  helpLink: {
    color: loginColors.accent,
  },
  rightPanel: {
    alignItems: 'center',
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: 40,
    paddingVertical: 40,
  },
  rightPanelCompact: {
    paddingHorizontal: 24,
    paddingTop: 8,
  },
  card: {
    backgroundColor: loginColors.card,
    borderRadius: 18,
    maxWidth: 440,
    paddingHorizontal: 36,
    paddingVertical: 36,
    width: '100%',
    ...Platform.select({
      ios: {
        shadowColor: '#000000',
        shadowOffset: { width: 0, height: 18 },
        shadowOpacity: 0.28,
        shadowRadius: 28,
      },
      android: {
        elevation: 12,
      },
      default: {
        shadowColor: '#000000',
        shadowOffset: { width: 0, height: 18 },
        shadowOpacity: 0.28,
        shadowRadius: 28,
      },
    }),
  },
  cardTitle: {
    color: loginColors.cardText,
    fontSize: 26,
    fontWeight: '700',
    lineHeight: 34,
  },
  cardSubtitle: {
    color: loginColors.cardMuted,
    fontSize: 14,
    marginBottom: 28,
    marginTop: 8,
  },
  input: {
    backgroundColor: loginColors.input,
    borderColor: loginColors.inputBorder,
    borderRadius: 8,
    borderWidth: 1,
    color: loginColors.cardText,
    fontSize: 15,
    marginBottom: 14,
    paddingHorizontal: 14,
    paddingVertical: 14,
  },
  button: {
    alignItems: 'center',
    backgroundColor: loginColors.button,
    borderRadius: 8,
    marginTop: 10,
    paddingVertical: 15,
  },
  buttonPressed: {
    opacity: 0.9,
  },
  buttonText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
    letterSpacing: 0.6,
  },
});
