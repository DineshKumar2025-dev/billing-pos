import { useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { DataTable } from '../../DataTable';
import { colors, superAdminStyles as styles } from '../../superAdminStyles';
import { formatCreated } from '../organizations/organizations';
import { RolesTab } from './RolesTab';
import { loadActiveRoles } from './roles';
import { StoreUsersTab } from './StoreUsersTab';
import { createUser, loadUser, loadUsers, resetUserPassword, setUserStatus } from './users';

type User = {
  id: number;
  email: string;
  role: string;
  status: string;
  created_at: string;
};

type Role = {
  id: number;
  name: string;
};

const sections = ['Superadmin Users', 'Store Users', 'Roles'] as const;

export function UsersTab({ email }: { email: string }) {
  const [section, setSection] = useState<(typeof sections)[number]>('Superadmin Users');

  return (
    <View style={styles.page}>
      <View style={[styles.content, { paddingBottom: 0 }]}>
        <Text style={styles.hello}>User Management</Text>
        <Text style={styles.subtitle}>Manage superadmin users, store users, and roles.</Text>
        <View style={styles.tabs}>
          {sections.map(item => {
            const active = section === item;
            return (
              <Pressable
                accessibilityRole="button"
                key={item}
                onPress={() => setSection(item)}
                style={[styles.tab, active ? styles.tabOn : styles.tabOff]}>
                <Text style={active ? styles.tabTextOn : styles.tabTextOff}>{item}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>
      {section === 'Superadmin Users' ? (
        <SuperadminUsersPanel />
      ) : section === 'Store Users' ? (
        <StoreUsersTab email={email} />
      ) : (
        <RolesTab email={email} />
      )}
    </View>
  );
}

function SuperadminUsersPanel() {
  const [items, setItems] = useState<User[]>([]);
  const [roles, setRoles] = useState<Role[]>([]);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState('superAdmin');
  const [error, setError] = useState('');
  const [formError, setFormError] = useState('');
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [resetting, setResetting] = useState<User | null>(null);
  const [selected, setSelected] = useState<User | null>(null);

  async function refresh() {
    setLoading(true);
    setError('');
    try {
      const [nextUsers, nextRoles] = await Promise.all([loadUsers(), loadActiveRoles()]);
      setItems(nextUsers);
      setRoles(nextRoles);
      if (nextRoles.length > 0) {
        const preferred =
          nextRoles.find(item => item.name === 'superAdmin') || nextRoles[0];
        setRole(preferred.name);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load users.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    refresh();
  }, []);

  function openCreate() {
    setResetting(null);
    setEmail('');
    setPassword('');
    setFormError('');
    setCreating(true);
  }

  function openReset(item: User) {
    setCreating(false);
    setSelected(null);
    setPassword('');
    setFormError('');
    setResetting(item);
  }

  function closeForm() {
    setCreating(false);
    setResetting(null);
    setFormError('');
  }

  async function onCreate() {
    const nextEmail = email.trim();
    if (!nextEmail) {
      setFormError('Enter an email.');
      return;
    }
    if (!password) {
      setFormError('Enter a password.');
      return;
    }
    if (!role.trim()) {
      setFormError('Choose a role.');
      return;
    }

    setFormError('');
    try {
      await createUser(nextEmail, password, role);
      closeForm();
      await refresh();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not create user.');
    }
  }

  async function onReset() {
    if (!resetting) {
      return;
    }
    if (!password) {
      setFormError('Enter a password.');
      return;
    }

    setFormError('');
    try {
      await resetUserPassword(resetting.id, password);
      closeForm();
      await refresh();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not reset password.');
    }
  }

  async function openDetails(id: number) {
    setError('');
    try {
      setSelected(await loadUser(id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load user.');
    }
  }

  async function changeStatus(id: number, status: string) {
    setError('');
    try {
      const updated = await setUserStatus(id, status);
      setItems(current => current.map(item => (item.id === updated.id ? { ...item, ...updated } : item)));
      if (selected?.id === updated.id) {
        setSelected(updated);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update status.');
    }
  }

  return (
    <View style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.pageHead}>
          <Text style={styles.panelTitle}>Superadmin users</Text>
          <Pressable accessibilityRole="button" onPress={openCreate} style={styles.headerButton}>
            <Text style={styles.primaryButtonText}>Create</Text>
          </Pressable>
        </View>

        {loading ? <Text style={styles.orgEmail}>Loading...</Text> : null}
        {!loading && items.length === 0 ? (
          <View style={styles.panel}>
            <Text style={styles.orgEmail}>No users yet.</Text>
          </View>
        ) : null}
        {items.length > 0 ? (
          <DataTable
            columns={userColumns}
            onActivate={id => changeStatus(Number(id), 'active')}
            onArchive={id => changeStatus(Number(id), 'archived')}
            onDeactivate={id => changeStatus(Number(id), 'deactivated')}
            onReset={id => {
              const item = items.find(row => row.id === Number(id));
              if (item) {
                openReset(item);
              }
            }}
            onView={id => openDetails(Number(id))}
            rows={items.map(userRow)}
          />
        ) : null}
        {error ? <Text style={styles.formError}>{error}</Text> : null}
      </ScrollView>

      {creating || resetting ? null : selected ? (
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.panelTitle}>{selected.email}</Text>
            <Text style={styles.subtitle}>User details</Text>
            <Detail label="Email" value={selected.email} />
            <Detail label="Role" value={selected.role} />
            <Detail label="Status" value={selected.status || 'active'} />
            <Detail label="Created" value={formatCreated(selected.created_at)} />
            <Detail label="Id" value={String(selected.id)} />
            <View style={styles.modalActions}>
              <Pressable accessibilityRole="button" onPress={() => setSelected(null)} style={styles.modalCancel}>
                <Text style={styles.sideButtonText}>Close</Text>
              </Pressable>
              {selected.status !== 'active' ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => changeStatus(selected.id, 'active')}
                  style={styles.headerButton}>
                  <Text style={styles.primaryButtonText}>Activate</Text>
                </Pressable>
              ) : null}
              {selected.status === 'active' ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => changeStatus(selected.id, 'deactivated')}
                  style={styles.headerButton}>
                  <Text style={styles.primaryButtonText}>Deactivate</Text>
                </Pressable>
              ) : null}
              {selected.status !== 'archived' ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => changeStatus(selected.id, 'archived')}
                  style={styles.modalCancel}>
                  <Text style={styles.actionDelete}>Archive</Text>
                </Pressable>
              ) : null}
              <Pressable accessibilityRole="button" onPress={() => openReset(selected)} style={styles.headerButton}>
                <Text style={styles.primaryButtonText}>Reset password</Text>
              </Pressable>
            </View>
          </View>
        </View>
      ) : null}

      {creating ? (
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.panelTitle}>New user</Text>
            <View style={[styles.field, { marginTop: 16 }]}>
              <Text style={styles.fieldLabel}>Email</Text>
              <TextInput
                autoCapitalize="none"
                keyboardType="email-address"
                onChangeText={setEmail}
                placeholder="user@company.com"
                placeholderTextColor={colors.muted}
                style={styles.fieldInput}
                value={email}
              />
            </View>
            <View style={[styles.field, { marginTop: 12 }]}>
              <Text style={styles.fieldLabel}>Password</Text>
              <TextInput
                onChangeText={setPassword}
                placeholder="Password"
                placeholderTextColor={colors.muted}
                secureTextEntry
                style={styles.fieldInput}
                value={password}
              />
            </View>
            <Text style={[styles.fieldLabel, { marginTop: 14 }]}>Role</Text>
            {roles.length === 0 ? (
              <Text style={styles.orgEmail}>Create a role first.</Text>
            ) : (
              roles.map(item => {
                const active = item.name === role;
                return (
                  <Pressable
                    accessibilityRole="button"
                    key={item.id}
                    onPress={() => setRole(item.name)}
                    style={[styles.navItem, active ? { backgroundColor: colors.navActive } : null]}>
                    <View style={[styles.navMark, active ? styles.navMarkOn : null]} />
                    <Text style={[styles.navText, active ? { color: colors.text, fontWeight: '700' } : null]}>
                      {item.name}
                    </Text>
                  </Pressable>
                );
              })
            )}
            {formError ? <Text style={styles.formError}>{formError}</Text> : null}
            <View style={styles.modalActions}>
              <Pressable accessibilityRole="button" onPress={closeForm} style={styles.modalCancel}>
                <Text style={styles.sideButtonText}>Cancel</Text>
              </Pressable>
              <Pressable accessibilityRole="button" onPress={onCreate} style={styles.headerButton}>
                <Text style={styles.primaryButtonText}>Create</Text>
              </Pressable>
            </View>
          </View>
        </View>
      ) : null}

      {resetting ? (
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.panelTitle}>Reset password</Text>
            <Text style={styles.subtitle}>Set a new password for {resetting.email}.</Text>
            <View style={[styles.field, { marginTop: 8 }]}>
              <Text style={styles.fieldLabel}>New password</Text>
              <TextInput
                onChangeText={setPassword}
                placeholder="New password"
                placeholderTextColor={colors.muted}
                secureTextEntry
                style={styles.fieldInput}
                value={password}
              />
            </View>
            {formError ? <Text style={styles.formError}>{formError}</Text> : null}
            <View style={styles.modalActions}>
              <Pressable accessibilityRole="button" onPress={closeForm} style={styles.modalCancel}>
                <Text style={styles.sideButtonText}>Cancel</Text>
              </Pressable>
              <Pressable accessibilityRole="button" onPress={onReset} style={styles.headerButton}>
                <Text style={styles.primaryButtonText}>Reset</Text>
              </Pressable>
            </View>
          </View>
        </View>
      ) : null}
    </View>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.sectionLine}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <Text style={styles.sectionLineText}>{value}</Text>
    </View>
  );
}

const userColumns = [
  { key: 'id', label: 'Id', flex: 0.5 },
  { key: 'email', label: 'Email', flex: 1.5 },
  { key: 'role', label: 'Role', flex: 1 },
  { key: 'status', label: 'Status', flex: 1 },
  { key: 'created', label: 'Created', flex: 1 },
];

function userRow(item: User) {
  return {
    id: String(item.id),
    email: item.email,
    role: item.role,
    status: item.status || 'active',
    created: formatCreated(item.created_at),
  };
}
