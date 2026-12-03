import { useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { DataTable } from '../../DataTable';
import { colors, superAdminStyles as styles } from '../../superAdminStyles';
import { formatCreated } from '../organizations/organizations';
import {
  createStoreUser,
  loadActiveRoles,
  loadSchemas,
  loadStoreUsers,
  setStoreUserStatus,
} from './roles';

type SchemaItem = {
  store_id: number;
  store_name: string;
  schema_name: string;
  organization_name: string;
};

type StoreUser = {
  id: string;
  email: string;
  role: string;
  status: string;
  schema_name: string;
  store_id: number;
  store_name: string;
  created_at: string;
};

type Role = {
  id: number;
  name: string;
};

export function StoreUsersTab(_props: { email: string }) {
  const [schemas, setSchemas] = useState<SchemaItem[]>([]);
  const [roles, setRoles] = useState<Role[]>([]);
  const [schemaQuery, setSchemaQuery] = useState('');
  const [schemaOpen, setSchemaOpen] = useState(false);
  const [selectedSchema, setSelectedSchema] = useState<SchemaItem | null>(null);
  const [users, setUsers] = useState<StoreUser[]>([]);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState('admin');
  const [error, setError] = useState('');
  const [formError, setFormError] = useState('');
  const [loading, setLoading] = useState(true);
  const [usersLoading, setUsersLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [selected, setSelected] = useState<StoreUser | null>(null);

  async function refreshSchemas() {
    setLoading(true);
    setError('');
    try {
      const [nextSchemas, nextRoles] = await Promise.all([loadSchemas(), loadActiveRoles()]);
      setSchemas(nextSchemas);
      setRoles(nextRoles);
      if (nextRoles.length > 0) {
        const preferred =
          nextRoles.find(item => item.name === 'admin') ||
          nextRoles.find(item => item.name === 'storeAdmin') ||
          nextRoles[0];
        setRole(preferred.name);
      }
      if (nextSchemas.length > 0) {
        const first = nextSchemas[0];
        setSelectedSchema(first);
        setSchemaOpen(false);
        setUsersLoading(true);
        try {
          setUsers(await loadStoreUsers(first.store_id));
        } catch (err) {
          setUsers([]);
          setError(err instanceof Error ? err.message : 'Could not load store users.');
        } finally {
          setUsersLoading(false);
        }
      } else {
        setSelectedSchema(null);
        setUsers([]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load schemas.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    refreshSchemas();
  }, []);

  async function chooseSchema(item: SchemaItem) {
    setSelectedSchema(item);
    setSchemaQuery('');
    setSchemaOpen(false);
    setUsersLoading(true);
    setError('');
    try {
      setUsers(await loadStoreUsers(item.store_id));
    } catch (err) {
      setUsers([]);
      setError(err instanceof Error ? err.message : 'Could not load store users.');
    } finally {
      setUsersLoading(false);
    }
  }

  function openCreate() {
    if (!selectedSchema) {
      setError('Select a schema first.');
      return;
    }
    setEmail('');
    setPassword('');
    setFormError('');
    setCreating(true);
  }

  function closeCreate() {
    setCreating(false);
    setFormError('');
  }

  async function onCreate() {
    if (!selectedSchema) {
      setFormError('Select a schema first.');
      return;
    }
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
      await createStoreUser(selectedSchema.store_id, nextEmail, password, role);
      closeCreate();
      setUsers(await loadStoreUsers(selectedSchema.store_id));
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not create store user.');
    }
  }

  async function changeStatus(userId: string, status: string) {
    if (!selectedSchema) {
      return;
    }
    setError('');
    try {
      const updated = await setStoreUserStatus(selectedSchema.store_id, userId, status);
      setUsers(current => current.map(item => (item.id === updated.id ? { ...item, ...updated } : item)));
      if (selected?.id === updated.id) {
        setSelected(updated);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update status.');
    }
  }

  const needle = schemaQuery.trim().toLowerCase();
  const filteredSchemas = schemas.filter(item => {
    const haystack = `${item.schema_name} ${item.store_name} ${item.organization_name}`.toLowerCase();
    return haystack.includes(needle);
  });

  return (
    <View style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.toolbarRow}>
          <View style={styles.toolbarSelect}>
            <Pressable
              accessibilityRole="button"
              onPress={() => setSchemaOpen(open => !open)}
              style={styles.selectField}>
              <Text style={selectedSchema ? styles.selectValue : styles.selectPlaceholder}>
                {selectedSchema
                  ? `${selectedSchema.schema_name} · ${selectedSchema.store_name}`
                  : 'Search schema'}
              </Text>
              <Text style={styles.selectCaret}>{schemaOpen ? '▲' : '▼'}</Text>
            </Pressable>
            {schemaOpen ? (
              <View style={styles.dropdown}>
                <TextInput
                  onChangeText={setSchemaQuery}
                  placeholder="Search schema"
                  placeholderTextColor={colors.muted}
                  style={styles.fieldInput}
                  value={schemaQuery}
                />
                <ScrollView style={styles.choiceList}>
                  {loading ? <Text style={styles.orgEmail}>Loading schemas...</Text> : null}
                  {!loading && filteredSchemas.length === 0 ? (
                    <Text style={styles.orgEmail}>No schemas found.</Text>
                  ) : null}
                  {filteredSchemas.map(item => {
                    const active = item.store_id === selectedSchema?.store_id;
                    return (
                      <Pressable
                        accessibilityRole="button"
                        key={item.store_id}
                        onPress={() => chooseSchema(item)}
                        style={[styles.navItem, active ? { backgroundColor: colors.navActive } : null]}>
                        <Text style={[styles.navText, active ? { color: colors.text, fontWeight: '700' } : null]}>
                          {item.schema_name}
                        </Text>
                        <Text style={styles.orgEmail}>
                          {item.store_name} · {item.organization_name}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              </View>
            ) : null}
          </View>
          <Pressable accessibilityRole="button" onPress={openCreate} style={styles.headerButton}>
            <Text style={styles.primaryButtonText}>Create</Text>
          </Pressable>
        </View>

        {!selectedSchema ? (
          <View style={[styles.panel, { marginTop: 14 }]}>
            <Text style={styles.orgEmail}>Select a schema to see its users.</Text>
          </View>
        ) : null}
        {selectedSchema && usersLoading ? <Text style={styles.orgEmail}>Loading users...</Text> : null}
        {selectedSchema && !usersLoading && users.length === 0 ? (
          <View style={styles.panel}>
            <Text style={styles.orgEmail}>No users in this schema yet.</Text>
          </View>
        ) : null}
        {selectedSchema && users.length > 0 ? (
          <DataTable
            columns={userColumns}
            onActivate={id => changeStatus(id, 'active')}
            onArchive={id => changeStatus(id, 'archived')}
            onDeactivate={id => changeStatus(id, 'deactivated')}
            onView={id => {
              const item = users.find(row => row.id === id);
              if (item) {
                setSelected(item);
              }
            }}
            rows={users.map(userRow)}
          />
        ) : null}
        {error ? <Text style={styles.formError}>{error}</Text> : null}
      </ScrollView>

      {selected ? (
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.panelTitle}>{selected.email}</Text>
            <Text style={styles.subtitle}>Store user details</Text>
            <Detail label="Email" value={selected.email} />
            <Detail label="Role" value={selected.role} />
            <Detail label="Status" value={selected.status || 'active'} />
            <Detail label="Schema" value={selected.schema_name} />
            <Detail label="Store" value={selected.store_name} />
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
              {selected.status === 'active' || !selected.status ? (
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
            </View>
          </View>
        </View>
      ) : null}

      {creating ? (
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.panelTitle}>New store user</Text>
            <Text style={styles.subtitle}>
              Create a user in {selectedSchema?.schema_name}. Admin goes to users only; other roles also create a staff record.
            </Text>
            <View style={[styles.field, { marginTop: 8 }]}>
              <Text style={styles.fieldLabel}>Email</Text>
              <TextInput
                autoCapitalize="none"
                keyboardType="email-address"
                onChangeText={setEmail}
                placeholder="user@store.com"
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
              <Pressable accessibilityRole="button" onPress={closeCreate} style={styles.modalCancel}>
                <Text style={styles.sideButtonText}>Cancel</Text>
              </Pressable>
              <Pressable accessibilityRole="button" onPress={onCreate} style={styles.headerButton}>
                <Text style={styles.primaryButtonText}>Create</Text>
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
  { key: 'email', label: 'Email', flex: 1.4 },
  { key: 'role', label: 'Role', flex: 1 },
  { key: 'status', label: 'Status', flex: 1 },
  { key: 'created', label: 'Created', flex: 1 },
];

function userRow(item: StoreUser) {
  return {
    id: String(item.id),
    email: item.email,
    role: item.role,
    status: item.status || 'active',
    created: formatCreated(item.created_at),
  };
}
