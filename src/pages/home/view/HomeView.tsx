import { useState } from 'react';
import { Pressable, ScrollView, Text, useWindowDimensions, View } from 'react-native';
import { AppTitleBar } from '../../../layout/view/AppTitleBar';
import type { LoginResult } from '../../login/model/LoginModel';
import { useAppRecords } from '../../../shared/storeData';
import { homeColors, homeStyles } from './homeStyles';

const navItems = ['Dashboard', 'Billing', 'Products', 'Customers', 'Reports'];

const quickActions = [
  {
    title: 'New bill',
    subtitle: 'Create a sales invoice',
  },
  {
    title: 'Add product',
    subtitle: 'Update your catalog',
  },
  {
    title: 'Collect payment',
    subtitle: 'Record customer dues',
  },
];

type HomeViewProps = {
  session: LoginResult;
  onSignOut: () => void;
  onOpenWorkspace?: () => void;
};

export function HomeView({ session, onSignOut, onOpenWorkspace }: HomeViewProps) {
  const [stats] = useAppRecords<{ label: string; value: string; hint: string }>('home-stats');
  const [recentBills] = useAppRecords<{ id: string; customer: string; amount: string; status: string }>('home-bills');
  const { width } = useWindowDimensions();
  const isCompact = width < 980;
  const [activeNav, setActiveNav] = useState(navItems[0]);

  return (
    <View
      style={[homeStyles.screen, isCompact ? homeStyles.screenStacked : null]}>
      <View
        style={[
          homeStyles.sidebar,
          isCompact ? homeStyles.sidebarCompact : null,
        ]}>
        <View>
          <View style={homeStyles.brandRow}>
            <View style={homeStyles.brandMark}>
              <View style={homeStyles.brandMarkInner} />
            </View>
            <Text style={homeStyles.brandName}>Billing</Text>
          </View>

          {navItems.map(item => {
            const active = item === activeNav;
            return (
              <Pressable
                accessibilityRole="button"
                key={item}
                onPress={() => {
                  setActiveNav(item);
                  if (item === 'Billing' || item === 'Dashboard') {
                    onOpenWorkspace?.();
                  }
                }}
                style={[homeStyles.navItem, active ? homeStyles.navItemActive : null]}>
                <Text style={[homeStyles.navText, active ? homeStyles.navTextActive : null]}>
                  {item}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <View style={homeStyles.sidebarFooter}>
          <Text numberOfLines={1} style={homeStyles.sidebarFooterTitle}>
            {session.email}
          </Text>
          <Text numberOfLines={1} style={homeStyles.sidebarFooterText}>
            Role: {session.role}
          </Text>
          {session.schema_name ? (
            <Text numberOfLines={1} style={homeStyles.sidebarFooterText}>
              Schema: {session.schema_name}
            </Text>
          ) : null}
          <Pressable
            accessibilityRole="button"
            onPress={onSignOut}
            style={homeStyles.logoutButton}>
            <Text style={homeStyles.logoutButtonText}>Logout</Text>
          </Pressable>
        </View>
      </View>

      <View style={homeStyles.mainColumn}>
        <AppTitleBar
          session={session}
          subtitle="Home"
          onSignOut={onSignOut}
          onBrandPress={() => setActiveNav('Dashboard')}
        />
        <ScrollView
          contentContainerStyle={homeStyles.main}
          style={{ flex: 1, backgroundColor: '#F3F4F6' }}>
        <View style={homeStyles.header}>
          <View>
            <Text style={homeStyles.headerTitle}>
              Start your <Text style={{ color: homeColors.accent }}>billing</Text>{' '}
              day
            </Text>
            <Text style={homeStyles.headerSubtitle}>
              Review sales, create bills, and manage store activity.
            </Text>
          </View>

          <View style={homeStyles.headerActions}>
            <Pressable style={homeStyles.secondaryButton}>
              <Text style={homeStyles.secondaryButtonText}>Export</Text>
            </Pressable>
            <Pressable
              style={homeStyles.primaryButton}
              onPress={() => onOpenWorkspace?.()}>
              <Text style={homeStyles.primaryButtonText}>NEW BILL</Text>
            </Pressable>
          </View>
        </View>

        <View style={homeStyles.statsRow}>
          {stats.map(stat => (
            <View key={stat.label} style={homeStyles.statCard}>
              <Text style={homeStyles.statLabel}>{stat.label}</Text>
              <Text style={homeStyles.statValue}>{stat.value}</Text>
              <Text style={homeStyles.statHint}>{stat.hint}</Text>
            </View>
          ))}
        </View>

        <View style={homeStyles.contentRow}>
          <View style={[homeStyles.panel, homeStyles.panelWide]}>
            <Text style={homeStyles.panelTitle}>Recent bills</Text>
            {recentBills.map((bill, index) => (
              <View
                key={bill.id}
                style={[
                  homeStyles.billRow,
                  index === recentBills.length - 1
                    ? homeStyles.billRowLast
                    : null,
                ]}>
                <View style={homeStyles.billMeta}>
                  <Text style={homeStyles.billId}>{bill.id}</Text>
                  <Text style={homeStyles.billCustomer}>{bill.customer}</Text>
                </View>
                <View>
                  <Text style={homeStyles.billAmount}>{bill.amount}</Text>
                  <View
                    style={[
                      homeStyles.statusPill,
                      bill.status === 'Paid'
                        ? homeStyles.statusPaid
                        : homeStyles.statusPending,
                    ]}>
                    <Text
                      style={[
                        homeStyles.statusText,
                        bill.status === 'Paid'
                          ? homeStyles.statusPaidText
                          : homeStyles.statusPendingText,
                      ]}>
                      {bill.status}
                    </Text>
                  </View>
                </View>
              </View>
            ))}
          </View>

          <View style={[homeStyles.panel, homeStyles.panelSide]}>
            <Text style={homeStyles.panelTitle}>Quick actions</Text>
            {quickActions.map(action => (
              <View key={action.title} style={homeStyles.actionItem}>
                <Text style={homeStyles.actionTitle}>{action.title}</Text>
                <Text style={homeStyles.actionSubtitle}>{action.subtitle}</Text>
              </View>
            ))}
          </View>
        </View>
        </ScrollView>
      </View>
    </View>
  );
}
