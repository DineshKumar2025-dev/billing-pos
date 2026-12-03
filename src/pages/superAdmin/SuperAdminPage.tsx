import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { AppTitleBar } from '../../layout/view/AppTitleBar';
import { colors, superAdminStyles as styles } from './superAdminStyles';
import { OrganizationsTab } from './tabs/organizations/OrganizationsTab';
import { StoresTab } from './tabs/stores/StoresTab';
import { UsersTab } from './tabs/users/UsersTab';

type SuperAdminPageProps = {
  email: string;
  onOpenHome: () => void;
  onSignOut: () => void;
};

const menu = ['Organizations', 'Store Management', 'User Management'] as const;

export function SuperAdminPage({
  email,
  onOpenHome,
  onSignOut,
}: SuperAdminPageProps) {
  const [section, setSection] = useState<(typeof menu)[number]>('Organizations');

  return (
    <View style={styles.screen}>
      <View style={styles.sidebar}>
        <View style={styles.sideTop}>
          <Text style={styles.brand}>Billing</Text>
        </View>
        <View style={styles.menuScroll}>
          {menu.map(item => {
            const active = section === item;
            return (
              <Pressable
                accessibilityRole="button"
                key={item}
                onPress={() => setSection(item)}
                style={[styles.navItem, active ? { backgroundColor: colors.navActive } : null]}>
                <View style={[styles.navMark, active ? styles.navMarkOn : null]} />
                <Text style={[styles.navText, active ? { color: colors.text, fontWeight: '700' } : null]}>
                  {item}
                </Text>
              </Pressable>
            );
          })}
        </View>
        <View style={styles.sideFoot}>
          <Pressable accessibilityRole="button" onPress={onOpenHome} style={styles.sideButton}>
            <Text style={styles.sideButtonText}>Home</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={onSignOut} style={styles.sideButton}>
            <Text style={styles.sideButtonText}>Sign out</Text>
          </Pressable>
        </View>
      </View>

      <View style={styles.body}>
        <AppTitleBar
          session={{ ok: true, email, role: 'superAdmin', schema_name: 'superadmin' }}
          subtitle="Super Admin"
          onSignOut={onSignOut}
          onBrandPress={onOpenHome}
        />
        {section === 'Organizations' ? (
          <OrganizationsTab email={email} />
        ) : section === 'Store Management' ? (
          <StoresTab email={email} />
        ) : (
          <UsersTab email={email} />
        )}
      </View>
    </View>
  );
}
