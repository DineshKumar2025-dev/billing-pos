import { useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { DataTable } from '../../DataTable';
import { colors, superAdminStyles as styles } from '../../superAdminStyles';
import { formatCreated } from '../organizations/organizations';
import { createRole, loadRoles, setRoleStatus } from './roles';

type Role = {
  id: number;
  name: string;
  description: string;
  status: string;
  created_at: string;
};

export function RolesTab(_props: { email: string }) {
  const [items, setItems] = useState<Role[]>([]);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [error, setError] = useState('');
  const [formError, setFormError] = useState('');
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);

  async function refresh() {
    setLoading(true);
    setError('');
    try {
      setItems(await loadRoles());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load roles.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    refresh();
  }, []);

  function openCreate() {
    setName('');
    setDescription('');
    setFormError('');
    setCreating(true);
  }

  function closeCreate() {
    setCreating(false);
    setFormError('');
  }

  async function onCreate() {
    const nextName = name.trim();
    if (!nextName) {
      setFormError('Enter a role name.');
      return;
    }
    setFormError('');
    try {
      await createRole(nextName, description.trim());
      closeCreate();
      await refresh();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not create role.');
    }
  }

  async function changeStatus(id: number, status: string) {
    setError('');
    try {
      const updated = await setRoleStatus(id, status);
      setItems(current => current.map(item => (item.id === updated.id ? { ...item, ...updated } : item)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update role status.');
    }
  }

  return (
    <View style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.pageHead}>
          <Text style={styles.panelTitle}>Roles</Text>
          <Pressable accessibilityRole="button" onPress={openCreate} style={styles.headerButton}>
            <Text style={styles.primaryButtonText}>Create</Text>
          </Pressable>
        </View>

        {loading ? <Text style={styles.orgEmail}>Loading...</Text> : null}
        {!loading && items.length === 0 ? (
          <View style={styles.panel}>
            <Text style={styles.orgEmail}>No roles yet.</Text>
          </View>
        ) : null}
        {items.length > 0 ? (
          <DataTable
            columns={roleColumns}
            onActivate={id => changeStatus(Number(id), 'active')}
            onArchive={id => changeStatus(Number(id), 'archived')}
            onDeactivate={id => changeStatus(Number(id), 'deactivated')}
            onDelete={id => changeStatus(Number(id), 'deleted')}
            rows={items.map(roleRow)}
          />
        ) : null}
        {error ? <Text style={styles.formError}>{error}</Text> : null}
      </ScrollView>

      {creating ? (
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.panelTitle}>New role</Text>
            <View style={[styles.field, { marginTop: 16 }]}>
              <Text style={styles.fieldLabel}>Name</Text>
              <TextInput
                autoCapitalize="none"
                onChangeText={setName}
                placeholder="role_name"
                placeholderTextColor={colors.muted}
                style={styles.fieldInput}
                value={name}
              />
            </View>
            <View style={[styles.field, { marginTop: 12 }]}>
              <Text style={styles.fieldLabel}>Description</Text>
              <TextInput
                onChangeText={setDescription}
                placeholder="What this role can do"
                placeholderTextColor={colors.muted}
                style={styles.fieldInput}
                value={description}
              />
            </View>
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

const roleColumns = [
  { key: 'id', label: 'Id', flex: 0.5 },
  { key: 'name', label: 'Name', flex: 1.1 },
  { key: 'description', label: 'Description', flex: 1.5 },
  { key: 'status', label: 'Status', flex: 0.9 },
  { key: 'created', label: 'Created', flex: 1 },
];

function roleRow(item: Role) {
  return {
    id: String(item.id),
    name: item.name,
    description: item.description || '—',
    status: item.status || 'active',
    created: formatCreated(item.created_at),
  };
}
