import { useState, type ReactNode } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import type { LoginResult } from '../../pages/login/model/LoginModel';
import type { ScreenName } from '../../shared/ScreenName';
import { AQUA } from '../../shared/theme';

type PosTopBarProps = {
  active: ScreenName;
  onMenu: () => void;
  onOpen: (name: ScreenName) => void;
  onNewOrder: () => void;
  session: LoginResult;
};

type MenuId = 'online';

export function PosTopBar({ active, onMenu, onOpen, onNewOrder, session }: PosTopBarProps) {
  const [open, setOpen] = useState<MenuId | null>(null);

  function close() {
    setOpen(null);
  }

  return (
    <View style={styles.shell}>
      <View style={styles.bar}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Menu"
          onPress={() => {
            close();
            onMenu();
          }}
          style={styles.menu}>
          <View style={styles.menuLine} />
          <View style={styles.menuLine} />
          <View style={styles.menuLine} />
        </Pressable>

        <Pressable
          accessibilityRole="button"
          onPress={() => {
            close();
            onOpen('Dashboard');
          }}
          style={styles.brand}>
          <View style={styles.logo}>
            <View style={styles.logoInner} />
          </View>
          <View>
            <Text style={styles.brandName}>Billing</Text>
            <Text style={styles.brandSub}>Restaurant billing</Text>
          </View>
        </Pressable>

        <View style={styles.tabs}>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              close();
              onNewOrder();
            }}
            style={[styles.tab, active === 'Billing' && styles.tabOn]}>
            <Text style={[styles.tabText, active === 'Billing' && styles.tabTextOn]}>
              + New Order
            </Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            onPress={() => {
              close();
              onOpen('Tables');
            }}
            style={[styles.tab, active === 'Tables' && styles.tabOn]}>
            <Text style={[styles.tabText, active === 'Tables' && styles.tabTextOn]}>
              Tables
            </Text>
          </Pressable>

          <MenuAnchor
            open={open === 'online'}
            menu={
              <>
                {['Swiggy', 'Zomato', 'Others'].map(label => (
                  <DropRow
                    key={label}
                    label={`${label} · Coming soon`}
                    onPress={() => {
                      close();
                      Alert.alert(label, 'Online deliveries are not live yet.');
                    }}
                  />
                ))}
              </>
            }>
            <Pressable
              accessibilityRole="button"
              onPress={() => setOpen(open === 'online' ? null : 'online')}
              style={styles.tab}>
              <Text style={styles.tabText}>Online Deliveries</Text>
              <Text style={styles.chevron}>
                {open === 'online' ? '▴' : '▾'}
              </Text>
            </Pressable>
          </MenuAnchor>

          <Pressable
            accessibilityRole="button"
            onPress={() => {
              close();
              onOpen('Kitchen');
            }}
            style={[styles.tab, active === 'Kitchen' && styles.tabOn]}>
            <Text
              style={[
                styles.tabText,
                active === 'Kitchen' && styles.tabTextOn,
              ]}>
              KOT
            </Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            onPress={() => {
              close();
              onOpen('Orders');
            }}
            style={[styles.tab, active === 'Orders' && styles.tabOn]}>
            <Text
              style={[styles.tabText, active === 'Orders' && styles.tabTextOn]}>
              Orders
            </Text>
          </Pressable>
        </View>

        <View style={styles.userChip}>
          <Text numberOfLines={1} style={styles.userEmail}>
            {session.email}
          </Text>
          <Text numberOfLines={1} style={styles.userMeta}>
            {session.role}
            {session.schema_name ? ` · ${session.schema_name}` : ''}
          </Text>
        </View>
      </View>

      {open ? (
        <Pressable
          accessibilityRole="button"
          onPress={close}
          style={styles.dismiss}
        />
      ) : null}
    </View>
  );
}

function MenuAnchor({
  open,
  menu,
  children,
}: {
  open: boolean;
  menu: ReactNode;
  children: ReactNode;
}) {
  return (
    <View style={styles.anchor}>
      {children}
      {open ? <View style={styles.drop}>{menu}</View> : null}
    </View>
  );
}

function DropRow({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.dropRow, pressed && styles.dropRowPressed]}>
      <Text style={styles.dropText}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  shell: {
    backgroundColor: AQUA.card,
    elevation: 20,
    overflow: 'visible',
    zIndex: 100,
  },
  bar: {
    alignItems: 'center',
    backgroundColor: AQUA.card,
    borderBottomColor: AQUA.line,
    borderBottomWidth: 1,
    flexDirection: 'row',
    overflow: 'visible',
    paddingHorizontal: 12,
    paddingVertical: 8,
    zIndex: 2,
  },
  menu: {
    alignItems: 'center',
    backgroundColor: AQUA.page,
    borderRadius: 10,
    gap: 4,
    height: 40,
    justifyContent: 'center',
    marginRight: 8,
    width: 40,
  },
  menuLine: {
    backgroundColor: AQUA.ink,
    borderRadius: 1,
    height: 2,
    width: 16,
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
  tabs: {
    alignItems: 'center',
    flex: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    justifyContent: 'flex-end',
    overflow: 'visible',
    paddingHorizontal: 8,
    zIndex: 3,
  },
  anchor: {
    overflow: 'visible',
    position: 'relative',
    zIndex: 5,
  },
  tab: {
    alignItems: 'center',
    backgroundColor: AQUA.card,
    borderColor: AQUA.line,
    borderRadius: 20,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  tabOn: { backgroundColor: AQUA.primary, borderColor: AQUA.primary },
  tabText: { color: AQUA.ink, fontSize: 14, fontWeight: '600' },
  tabTextOn: { color: AQUA.onPrimary },
  chevron: { color: AQUA.ink, fontSize: 11, fontWeight: '600' },
  userChip: {
    backgroundColor: AQUA.page,
    borderColor: AQUA.line,
    borderRadius: 10,
    borderWidth: 1,
    marginLeft: 12,
    maxWidth: 220,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  userEmail: { color: AQUA.ink, fontSize: 13, fontWeight: '700' },
  userMeta: { color: '#8b93a0', fontSize: 11, marginTop: 2 },
  drop: {
    backgroundColor: AQUA.card,
    borderColor: AQUA.line,
    borderRadius: 14,
    borderWidth: 1,
    elevation: 12,
    left: 0,
    minWidth: 180,
    paddingVertical: 6,
    position: 'absolute',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.16,
    shadowRadius: 16,
    top: '100%',
    marginTop: 6,
    zIndex: 20,
  },
  dropRow: {
    backgroundColor: AQUA.card,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  dropRowPressed: {
    backgroundColor: AQUA.soft,
  },
  dropText: { color: AQUA.ink, fontSize: 15, fontWeight: '600' },
  dismiss: {
    ...StyleSheet.absoluteFillObject,
    bottom: -4000,
    top: 0,
    zIndex: 1,
  },
});
