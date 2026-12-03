import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { LoginResult } from '../../pages/login/model/LoginModel';
import { sidebarFor, useRoleAccess } from '../../pages/settings/model/SettingsModel';
import {
  MODULE_LABELS,
  type ScreenName,
} from '../../shared/ScreenName';
import { AQUA } from '../../shared/theme';

type SideBarProps = {
  open: boolean;
  active: ScreenName;
  onClose: () => void;
  onOpen: (name: ScreenName) => void;
  onSignOut: () => void;
  session: LoginResult;
};

export function SideBar({
  open,
  active,
  onClose,
  onOpen,
  onSignOut,
  session,
}: SideBarProps) {
  useRoleAccess();
  const screens = sidebarFor(session.role);

  if (!open) {
    return null;
  }

  return (
    <View style={styles.drawer}>
      <View style={styles.titleRow}>
        <Text style={styles.title}>Billing</Text>
        <Pressable
          accessibilityRole="button"
          onPress={onClose}
          style={styles.close}>
          <Text style={styles.closeText}>Close</Text>
        </Pressable>
      </View>
      <ScrollView style={styles.list}>
        {screens.map(name => {
          const selected = name === active;
          return (
            <Pressable
              key={name}
              accessibilityRole="button"
              onPress={() => onOpen(name)}
              style={[styles.row, selected && styles.rowOn]}>
              <Text style={[styles.rowText, selected && styles.rowTextOn]}>
                {MODULE_LABELS[name]}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
      <View style={styles.userBox}>
        <Text numberOfLines={1} style={styles.userEmail}>
          {session.email}
        </Text>
        <Text numberOfLines={1} style={styles.biller}>
          Role: {session.role}
        </Text>
        {session.schema_name ? (
          <Text numberOfLines={1} style={styles.biller}>
            Schema: {session.schema_name}
          </Text>
        ) : null}
      </View>
      <Pressable
        accessibilityRole="button"
        onPress={onSignOut}
        style={styles.signOut}>
        <Text style={styles.signOutText}>Logout</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  drawer: {
    backgroundColor: AQUA.card,
    borderRightColor: AQUA.line,
    borderRightWidth: 1,
    height: '100%',
    maxWidth: '86%',
    paddingBottom: 16,
    paddingHorizontal: 12,
    paddingTop: 16,
    width: 240,
  },
  titleRow: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  title: { color: '#111111', fontSize: 18, fontWeight: '600' },
  close: {
    backgroundColor: AQUA.headerOn,
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  closeText: { color: '#111111', fontSize: 13, fontWeight: '600' },
  list: { flex: 1 },
  row: {
    backgroundColor: AQUA.card,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 11,
  },
  rowOn: { backgroundColor: AQUA.mark },
  rowText: { color: '#111111', fontSize: 16, fontWeight: '500' },
  rowTextOn: { color: AQUA.markInk },
  userBox: {
    backgroundColor: AQUA.headerOn,
    borderRadius: 8,
    marginBottom: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  userEmail: {
    color: '#111111',
    fontSize: 14,
    fontWeight: '700',
    marginBottom: 4,
  },
  signOut: {
    backgroundColor: AQUA.card,
    borderColor: AQUA.line,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 12,
  },
  signOutText: { color: '#111111', fontSize: 16, fontWeight: '500' },
  biller: {
    color: '#737373',
    fontSize: 12,
    paddingTop: 2,
  },
});
