import { Platform, StyleSheet } from 'react-native';

export const homeColors = {
  background: '#1A1A1A',
  sidebar: '#141414',
  panelText: '#FFFFFF',
  accent: '#2F6FED',
  muted: '#A3A3A3',
  softMuted: '#6B7280',
  card: '#FFFFFF',
  cardSoft: '#F7F8FA',
  cardText: '#1A1A1A',
  border: '#E5E7EB',
  button: '#E11D2E',
  success: '#16A34A',
  warning: '#F59E0B',
};

export const homeStyles = StyleSheet.create({
  screen: {
    backgroundColor: homeColors.background,
    flex: 1,
    flexDirection: 'row',
  },
  screenStacked: {
    flexDirection: 'column',
  },
  sidebar: {
    backgroundColor: homeColors.sidebar,
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 28,
    width: 250,
  },
  sidebarCompact: {
    width: '100%',
  },
  brandRow: {
    alignItems: 'center',
    flexDirection: 'row',
    marginBottom: 36,
  },
  brandMark: {
    alignItems: 'center',
    borderColor: '#FFFFFF',
    borderRadius: 4,
    borderWidth: 2,
    height: 26,
    justifyContent: 'center',
    marginRight: 10,
    width: 26,
  },
  brandMarkInner: {
    backgroundColor: '#FFFFFF',
    height: 9,
    width: 9,
  },
  brandName: {
    color: homeColors.panelText,
    fontSize: 18,
    fontWeight: '700',
  },
  navItem: {
    borderRadius: 10,
    marginBottom: 8,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  navItemActive: {
    backgroundColor: '#242424',
  },
  navText: {
    color: homeColors.muted,
    fontSize: 15,
    fontWeight: '600',
  },
  navTextActive: {
    color: homeColors.panelText,
  },
  sidebarFooter: {
    borderTopColor: '#2A2A2A',
    borderTopWidth: 1,
    paddingTop: 18,
  },
  sidebarFooterTitle: {
    color: homeColors.panelText,
    fontSize: 13,
    fontWeight: '700',
    marginBottom: 6,
  },
  sidebarFooterText: {
    color: homeColors.muted,
    fontSize: 12,
    lineHeight: 18,
  },
  logoutButton: {
    alignItems: 'center',
    backgroundColor: '#242424',
    borderRadius: 8,
    marginTop: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  logoutButtonText: {
    color: homeColors.panelText,
    fontSize: 13,
    fontWeight: '700',
  },
  mainColumn: {
    flex: 1,
    minWidth: 0,
  },
  main: {
    backgroundColor: '#F3F4F6',
    flexGrow: 1,
    paddingHorizontal: 28,
    paddingVertical: 24,
  },
  header: {
    alignItems: 'flex-start',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 24,
  },
  headerTitle: {
    color: homeColors.cardText,
    fontSize: 28,
    fontWeight: '700',
  },
  headerSubtitle: {
    color: homeColors.softMuted,
    fontSize: 14,
    marginTop: 4,
  },
  headerActions: {
    flexDirection: 'row',
    gap: 10,
  },
  secondaryButton: {
    backgroundColor: homeColors.card,
    borderColor: homeColors.border,
    borderRadius: 8,
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  secondaryButtonText: {
    color: homeColors.cardText,
    fontSize: 13,
    fontWeight: '700',
  },
  primaryButton: {
    backgroundColor: homeColors.button,
    borderRadius: 8,
    paddingHorizontal: 18,
    paddingVertical: 12,
  },
  primaryButtonText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 0.4,
  },
  statsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 16,
    marginBottom: 20,
  },
  statCard: {
    backgroundColor: homeColors.card,
    borderRadius: 14,
    flexGrow: 1,
    minWidth: 180,
    paddingHorizontal: 18,
    paddingVertical: 18,
    ...Platform.select({
      ios: {
        shadowColor: '#000000',
        shadowOffset: { width: 0, height: 8 },
        shadowOpacity: 0.08,
        shadowRadius: 16,
      },
      android: {
        elevation: 3,
      },
      default: {
        shadowColor: '#000000',
        shadowOffset: { width: 0, height: 8 },
        shadowOpacity: 0.08,
        shadowRadius: 16,
      },
    }),
  },
  statLabel: {
    color: homeColors.softMuted,
    fontSize: 13,
    fontWeight: '600',
  },
  statValue: {
    color: homeColors.cardText,
    fontSize: 28,
    fontWeight: '700',
    marginTop: 10,
  },
  statHint: {
    color: homeColors.accent,
    fontSize: 12,
    fontWeight: '600',
    marginTop: 8,
  },
  contentRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 16,
  },
  panel: {
    backgroundColor: homeColors.card,
    borderRadius: 14,
    flexGrow: 1,
    minWidth: 280,
    paddingHorizontal: 20,
    paddingVertical: 20,
    ...Platform.select({
      ios: {
        shadowColor: '#000000',
        shadowOffset: { width: 0, height: 8 },
        shadowOpacity: 0.08,
        shadowRadius: 16,
      },
      android: {
        elevation: 3,
      },
      default: {
        shadowColor: '#000000',
        shadowOffset: { width: 0, height: 8 },
        shadowOpacity: 0.08,
        shadowRadius: 16,
      },
    }),
  },
  panelWide: {
    flexBasis: '58%',
  },
  panelSide: {
    flexBasis: '34%',
  },
  panelTitle: {
    color: homeColors.cardText,
    fontSize: 18,
    fontWeight: '700',
    marginBottom: 16,
  },
  billRow: {
    alignItems: 'center',
    borderBottomColor: homeColors.border,
    borderBottomWidth: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 14,
  },
  billRowLast: {
    borderBottomWidth: 0,
  },
  billMeta: {
    flex: 1,
    paddingRight: 12,
  },
  billId: {
    color: homeColors.cardText,
    fontSize: 14,
    fontWeight: '700',
  },
  billCustomer: {
    color: homeColors.softMuted,
    fontSize: 12,
    marginTop: 4,
  },
  billAmount: {
    color: homeColors.cardText,
    fontSize: 14,
    fontWeight: '700',
  },
  statusPill: {
    alignSelf: 'flex-end',
    borderRadius: 999,
    marginTop: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  statusPaid: {
    backgroundColor: '#DCFCE7',
  },
  statusPending: {
    backgroundColor: '#FEF3C7',
  },
  statusText: {
    fontSize: 11,
    fontWeight: '700',
  },
  statusPaidText: {
    color: homeColors.success,
  },
  statusPendingText: {
    color: '#B45309',
  },
  actionItem: {
    backgroundColor: homeColors.cardSoft,
    borderRadius: 12,
    marginBottom: 12,
    paddingHorizontal: 16,
    paddingVertical: 16,
  },
  actionTitle: {
    color: homeColors.cardText,
    fontSize: 15,
    fontWeight: '700',
  },
  actionSubtitle: {
    color: homeColors.softMuted,
    fontSize: 12,
    marginTop: 4,
  },
});
