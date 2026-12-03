import { useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { DataTable } from '../../DataTable';
import { colors, superAdminStyles as styles } from '../../superAdminStyles';
import { formatCreated, loadOrganizations } from '../organizations/organizations';
import {
  createStore,
  createStoreAdmin,
  deleteStore,
  loadStore,
  loadStoreAdmins,
  loadStores,
  updateStore,
} from './stores';

type StoreAdmin = {
  id: number;
  email: string;
  role: string;
  schema_name: string;
  store_id: number;
  store_name: string;
  created_at: string;
};

type Organization = {
  id: number;
  name: string;
  email: string;
  schema_name: string;
};

type Store = {
  id: number;
  name: string;
  organization_id: number;
  organization_name: string;
  schema_name: string;
  created_at: string;
};

export function StoresTab(_props: { email: string }) {
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [stores, setStores] = useState<Store[]>([]);
  const [name, setName] = useState('');
  const [branchCode, setBranchCode] = useState('');
  const [branchAddress, setBranchAddress] = useState('');
  const [branchIsActive, setBranchIsActive] = useState(true);
  const [organizationId, setOrganizationId] = useState<number | null>(null);
  const [orgQuery, setOrgQuery] = useState('');
  const [orgOpen, setOrgOpen] = useState(false);
  const [error, setError] = useState('');
  const [formError, setFormError] = useState('');
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<Store | null>(null);
  const [selected, setSelected] = useState<Store | null>(null);
  const [pendingDelete, setPendingDelete] = useState<Store | null>(null);
  const [adminStore, setAdminStore] = useState<Store | null>(null);
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [existingAdmins, setExistingAdmins] = useState<StoreAdmin[]>([]);
  const [adminsLoading, setAdminsLoading] = useState(false);

  async function refresh() {
    setLoading(true);
    setError('');
    try {
      const [nextOrganizations, nextStores] = await Promise.all([
        loadOrganizations(),
        loadStores(),
      ]);
      setOrganizations(nextOrganizations);
      setStores(nextStores);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load stores.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    refresh();
  }, []);

  function openCreate() {
    setEditing(null);
    setName('');
    setBranchCode('');
    setBranchAddress('');
    setBranchIsActive(true);
    setFormError('');
    setOrganizationId(null);
    setOrgQuery('');
    setOrgOpen(false);
    setCreating(true);
  }

  function openEdit(item: Store) {
    setCreating(false);
    setEditing(item);
    setName(item.name);
    setOrganizationId(item.organization_id);
    setOrgQuery('');
    setOrgOpen(false);
    setFormError('');
  }

  function closeForm() {
    setCreating(false);
    setEditing(null);
    setOrgOpen(false);
    setFormError('');
  }

  function chooseOrganization(id: number) {
    setOrganizationId(id);
    setOrgQuery('');
    setOrgOpen(false);
  }

  async function onSave() {
    const nextName = name.trim();
    if (!nextName) {
      setFormError('Enter a branch name.');
      return;
    }
    if (nextName.length > 20) {
      setFormError('Branch name must be 20 characters or fewer.');
      return;
    }
    if (!editing && branchCode.trim().length > 10) {
      setFormError('Branch code must be 10 characters or fewer.');
      return;
    }
    if (!organizationId) {
      setFormError('Choose an organization.');
      return;
    }

    setFormError('');
    try {
      if (editing) {
        const saved = await updateStore(editing.id, nextName, organizationId);
        if (selected?.id === editing.id) {
          setSelected(saved);
        }
      } else {
        await createStore(nextName, organizationId, {
          branch_code: branchCode.trim(),
          address: branchAddress.trim(),
          is_active: branchIsActive,
        });
      }
      closeForm();
      await refresh();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not save store.');
    }
  }

  function askDelete(item: Store) {
    setCreating(false);
    setEditing(null);
    setAdminStore(null);
    setPendingDelete(item);
  }

  async function openCreateAdmin(item: Store) {
    setCreating(false);
    setEditing(null);
    setPendingDelete(null);
    setSelected(null);
    setAdminEmail('');
    setAdminPassword('');
    setFormError('');
    setExistingAdmins([]);
    setAdminStore(item);
    setAdminsLoading(true);
    try {
      setExistingAdmins(await loadStoreAdmins(item.id));
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not load store admins.');
    } finally {
      setAdminsLoading(false);
    }
  }

  function closeAdminForm() {
    setAdminStore(null);
    setExistingAdmins([]);
    setFormError('');
  }

  async function onCreateAdmin() {
    if (!adminStore) {
      return;
    }
    const email = adminEmail.trim();
    if (!email) {
      setFormError('Enter an email.');
      return;
    }
    if (!adminPassword) {
      setFormError('Enter a password.');
      return;
    }

    setFormError('');
    try {
      await createStoreAdmin(adminStore.id, email, adminPassword);
      setAdminEmail('');
      setAdminPassword('');
      setExistingAdmins(await loadStoreAdmins(adminStore.id));
      setError('');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not create store admin.');
    }
  }

  async function confirmDelete() {
    if (!pendingDelete) {
      return;
    }
    setError('');
    try {
      await deleteStore(pendingDelete.id);
      if (selected?.id === pendingDelete.id) {
        setSelected(null);
      }
      setPendingDelete(null);
      await refresh();
    } catch (err) {
      setPendingDelete(null);
      setError(err instanceof Error ? err.message : 'Could not delete store.');
    }
  }

  async function openDetails(id: number) {
    setError('');
    try {
      setSelected(await loadStore(id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load store.');
    }
  }

  const selectedOrganization = organizations.find(item => item.id === organizationId);
  const orgNeedle = orgQuery.trim().toLowerCase();
  const filteredOrganizations = organizations.filter(item =>
    item.name.toLowerCase().includes(orgNeedle),
  );

  const formModal =
    creating || editing !== null ? (
      <View style={styles.modalBackdrop}>
        <View style={styles.modalCard}>
          <Text style={styles.panelTitle}>{editing ? 'Edit branch' : 'New branch'}</Text>
          <Text style={[styles.fieldLabel, { marginTop: 14 }]}>Organization</Text>
          {editing ? (
            <Text style={styles.sectionLineText}>{editing.organization_name}</Text>
          ) : organizations.length === 0 ? (
            <Text style={styles.orgEmail}>Create an organization before adding a branch.</Text>
          ) : (
            <View>
              <Pressable
                accessibilityRole="button"
                onPress={() => setOrgOpen(open => !open)}
                style={styles.selectField}>
                <Text style={selectedOrganization ? styles.selectValue : styles.selectPlaceholder}>
                  {selectedOrganization ? selectedOrganization.name : 'Select organization'}
                </Text>
                <Text style={styles.selectCaret}>{orgOpen ? '▲' : '▼'}</Text>
              </Pressable>
              {orgOpen ? (
                <View style={styles.dropdown}>
                  <TextInput
                    onChangeText={setOrgQuery}
                    placeholder="Search organization"
                    placeholderTextColor={colors.muted}
                    style={styles.fieldInput}
                    value={orgQuery}
                  />
                  <ScrollView style={styles.choiceList}>
                    {filteredOrganizations.length === 0 ? (
                      <Text style={styles.orgEmail}>No organizations found.</Text>
                    ) : (
                      filteredOrganizations.map(item => {
                        const active = item.id === organizationId;
                        return (
                          <Pressable
                            accessibilityRole="button"
                            key={item.id}
                            onPress={() => chooseOrganization(item.id)}
                            style={[styles.navItem, active ? { backgroundColor: colors.navActive } : null]}>
                            <Text
                              style={[styles.navText, active ? { color: colors.text, fontWeight: '700' } : null]}>
                              {item.name}
                            </Text>
                          </Pressable>
                        );
                      })
                    )}
                  </ScrollView>
                </View>
              ) : null}
            </View>
          )}
          {!editing && selectedOrganization ? (
            <Text style={styles.orgEmail}>
              This branch will use the {selectedOrganization.schema_name} schema.
            </Text>
          ) : null}
          <View style={[styles.field, { marginTop: 16 }]}>
            <Text style={styles.fieldLabel}>Branch name</Text>
            <TextInput
              maxLength={20}
              onChangeText={setName}
              placeholder="Branch name"
              placeholderTextColor={colors.muted}
              style={styles.fieldInput}
              value={name}
            />
          </View>
          {!editing ? (
            <>
              <View style={[styles.field, { marginTop: 12 }]}>
                <Text style={styles.fieldLabel}>Branch code (optional)</Text>
                <TextInput
                  autoCapitalize="characters"
                  maxLength={10}
                  onChangeText={setBranchCode}
                  placeholder="Branch code"
                  placeholderTextColor={colors.muted}
                  style={styles.fieldInput}
                  value={branchCode}
                />
              </View>
              <View style={[styles.field, { marginTop: 12 }]}>
                <Text style={styles.fieldLabel}>Address (optional)</Text>
                <TextInput
                  onChangeText={setBranchAddress}
                  placeholder="Branch address"
                  placeholderTextColor={colors.muted}
                  style={styles.fieldInput}
                  value={branchAddress}
                />
              </View>
              <Pressable
                accessibilityRole="button"
                onPress={() => setBranchIsActive(active => !active)}
                style={styles.sectionLine}>
                <Text style={styles.sectionLineText}>
                  Status: {branchIsActive ? 'Active' : 'Inactive'} (tap to change)
                </Text>
              </Pressable>
            </>
          ) : null}
          {formError ? <Text style={styles.formError}>{formError}</Text> : null}
          <View style={styles.modalActions}>
            <Pressable accessibilityRole="button" onPress={closeForm} style={styles.modalCancel}>
              <Text style={styles.sideButtonText}>Cancel</Text>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={onSave} style={styles.headerButton}>
              <Text style={styles.primaryButtonText}>{editing ? 'Save' : 'Create branch'}</Text>
            </Pressable>
          </View>
        </View>
      </View>
    ) : null;

  const detailsModal = selected ? (
    <View style={styles.modalBackdrop}>
      <View style={styles.modalCard}>
        <Text style={styles.panelTitle}>{selected.name}</Text>
        <Text style={styles.subtitle}>Branch details</Text>
        <Detail label="Branch" value={selected.name} />
        <Detail label="Organization" value={selected.organization_name} />
        <Detail label="Schema" value={selected.schema_name} />
        <Detail label="Created" value={formatCreated(selected.created_at)} />
        <Detail label="Id" value={String(selected.id)} />
        <View style={styles.modalActions}>
          <Pressable accessibilityRole="button" onPress={() => setSelected(null)} style={styles.modalCancel}>
            <Text style={styles.sideButtonText}>Close</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={() => openEdit(selected)} style={styles.headerButton}>
            <Text style={styles.primaryButtonText}>Edit</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() => openCreateAdmin(selected)}
            style={styles.headerButton}>
            <Text style={styles.primaryButtonText}>Create admin</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={() => askDelete(selected)} style={styles.deleteButton}>
            <Text style={styles.primaryButtonText}>Delete</Text>
          </Pressable>
        </View>
      </View>
    </View>
  ) : null;

  return (
    <View style={styles.page}>
      <ScrollView contentContainerStyle={styles.content}>
      <View style={styles.pageHead}>
        <View>
          <Text style={styles.hello}>Branch Management</Text>
          <Text style={styles.subtitle}>Create a branch under an organization.</Text>
        </View>
        <Pressable accessibilityRole="button" onPress={openCreate} style={styles.headerButton}>
          <Text style={styles.primaryButtonText}>Create</Text>
        </Pressable>
      </View>

      <Text style={styles.panelTitle}>Branch list</Text>
      {loading ? <Text style={styles.orgEmail}>Loading...</Text> : null}
      {!loading && stores.length === 0 ? (
        <View style={styles.panel}>
          <Text style={styles.orgEmail}>No branches yet.</Text>
        </View>
      ) : null}
      {stores.length > 0 ? (
        <DataTable
          columns={storeColumns}
          onEdit={id => {
            const item = stores.find(row => row.id === Number(id));
            if (item) {
              openEdit(item);
            }
          }}
          onDelete={id => {
            const item = stores.find(row => row.id === Number(id));
            if (item) {
              askDelete(item);
            }
          }}
          onCreateAdmin={id => {
            const item = stores.find(row => row.id === Number(id));
            if (item) {
              openCreateAdmin(item);
            }
          }}
          onView={id => openDetails(Number(id))}
          rows={stores.map(storeRow)}
        />
      ) : null}
      {error ? <Text style={styles.formError}>{error}</Text> : null}
      </ScrollView>
      {editing || pendingDelete || adminStore ? null : detailsModal}
      {adminStore ? (
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.panelTitle}>Store admin</Text>
            <Text style={styles.subtitle}>
              Admin users in the {adminStore.schema_name} schema for {adminStore.name}.
            </Text>
            {adminsLoading ? <Text style={styles.orgEmail}>Loading admins...</Text> : null}
            {!adminsLoading && existingAdmins.length === 0 ? (
              <Text style={styles.orgEmail}>No admin account yet.</Text>
            ) : null}
            {existingAdmins.map(admin => (
              <View key={admin.id} style={styles.sectionLine}>
                <Text style={styles.sectionLineText}>{admin.email}</Text>
                <Text style={styles.orgEmail}>
                  Role: {admin.role} · Id: {admin.id} · Created: {formatCreated(admin.created_at)}
                </Text>
              </View>
            ))}
            <Text style={[styles.panelTitle, { marginTop: 16 }]}>Create store admin</Text>
            <View style={[styles.field, { marginTop: 8 }]}>
              <Text style={styles.fieldLabel}>Email</Text>
              <TextInput
                autoCapitalize="none"
                keyboardType="email-address"
                onChangeText={setAdminEmail}
                placeholder="admin@store.com"
                placeholderTextColor={colors.muted}
                style={styles.fieldInput}
                value={adminEmail}
              />
            </View>
            <View style={[styles.field, { marginTop: 12 }]}>
              <Text style={styles.fieldLabel}>Password</Text>
              <TextInput
                onChangeText={setAdminPassword}
                placeholder="Password"
                placeholderTextColor={colors.muted}
                secureTextEntry
                style={styles.fieldInput}
                value={adminPassword}
              />
            </View>
            {formError ? <Text style={styles.formError}>{formError}</Text> : null}
            <View style={styles.modalActions}>
              <Pressable accessibilityRole="button" onPress={closeAdminForm} style={styles.modalCancel}>
                <Text style={styles.sideButtonText}>Close</Text>
              </Pressable>
              <Pressable accessibilityRole="button" onPress={onCreateAdmin} style={styles.headerButton}>
                <Text style={styles.primaryButtonText}>Create admin</Text>
              </Pressable>
            </View>
          </View>
        </View>
      ) : null}
      {pendingDelete ? (
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.panelTitle}>Delete branch</Text>
            <Text style={styles.subtitle}>
              Delete {pendingDelete.name} and deactivate its branch. The organization schema and its data will be kept.
            </Text>
            <View style={styles.modalActions}>
              <Pressable
                accessibilityRole="button"
                onPress={() => setPendingDelete(null)}
                style={styles.modalCancel}>
                <Text style={styles.sideButtonText}>Cancel</Text>
              </Pressable>
              <Pressable accessibilityRole="button" onPress={confirmDelete} style={styles.deleteButton}>
                <Text style={styles.primaryButtonText}>Delete</Text>
              </Pressable>
            </View>
          </View>
        </View>
      ) : null}
      {formModal}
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

const storeColumns = [
  { key: 'id', label: 'Id', flex: 0.5 },
  { key: 'name', label: 'Branch', flex: 1.2 },
  { key: 'organization', label: 'Organization', flex: 1.2 },
  { key: 'schema', label: 'Schema', flex: 1.2 },
  { key: 'created', label: 'Created', flex: 1.1 },
];

function storeRow(store: Store) {
  return {
    id: String(store.id),
    name: store.name,
    organization: store.organization_name,
    schema: store.schema_name,
    created: formatCreated(store.created_at),
  };
}
