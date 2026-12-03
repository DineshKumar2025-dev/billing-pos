import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { LoginResult } from '../../pages/login/model/LoginModel';
import { AQUA } from '../../shared/theme';

type AppTitleBarProps = {
  session: LoginResult;
  subtitle?: string;
  onSignOut?: () => void;
  onBrandPress?: () => void;
};

export function AppTitleBar({
  session,
  subtitle = 'Restaurant billing',
  onSignOut,
  onBrandPress,
}: AppTitleBarProps) {
  return (
    <View style={styles.shell}>
      <View style={styles.bar}>
        <Pressable
          accessibilityRole="button"
          onPress={onBrandPress}
          style={styles.brand}>
          <View style={styles.logo}>
            <View style={styles.logoInner} />
          </View>
          <View>
            <Text style={styles.brandName}>Billing</Text>
            <Text style={styles.brandSub}>{subtitle}</Text>
          </View>
        </Pressable>

        <View style={styles.spacer} />

        <View style={styles.userChip}>
          <Text numberOfLines={1} style={styles.userEmail}>
            {session.email}
          </Text>
          <Text numberOfLines={1} style={styles.userMeta}>
            {session.role}
            {session.schema_name ? ` · ${session.schema_name}` : ''}
          </Text>
        </View>

        {onSignOut ? (
          <Pressable
            accessibilityRole="button"
            onPress={onSignOut}
            style={styles.logout}>
            <Text style={styles.logoutText}>Logout</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  shell: {
    backgroundColor: AQUA.card,
    elevation: 8,
    zIndex: 20,
  },
  bar: {
    alignItems: 'center',
    backgroundColor: AQUA.card,
    borderBottomColor: AQUA.line,
    borderBottomWidth: 1,
    flexDirection: 'row',
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  brand: { alignItems: 'center', flexDirection: 'row', gap: 8 },
  logo: {
    alignItems: 'center',
    borderColor: AQUA.primary,
    borderRadius: 8,
    borderWidth: 2,
    height: 36,
    justifyContent: 'center',
    width: 36,
  },
  logoInner: {
    backgroundColor: AQUA.primary,
    height: 12,
    width: 12,
  },
  brandName: { color: '#2a2f36', fontSize: 16, fontWeight: '600' },
  brandSub: { color: '#8b93a0', fontSize: 11 },
  spacer: { flex: 1 },
  userChip: {
    backgroundColor: AQUA.page,
    borderColor: AQUA.line,
    borderRadius: 10,
    borderWidth: 1,
    marginLeft: 12,
    maxWidth: 240,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  userEmail: { color: AQUA.ink, fontSize: 13, fontWeight: '700' },
  userMeta: { color: '#8b93a0', fontSize: 11, marginTop: 2 },
  logout: {
    backgroundColor: AQUA.page,
    borderColor: AQUA.line,
    borderRadius: 10,
    borderWidth: 1,
    marginLeft: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  logoutText: {
    color: AQUA.ink,
    fontSize: 13,
    fontWeight: '700',
  },
});
