import { useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { DataTable } from '../../DataTable';
import { colors, superAdminStyles as styles } from '../../superAdminStyles';
import {
  createOrganization,
  formatCreated,
  loadOrganization,
  loadOrganizations,
  schemaFromName,
  updateOrganization,
} from './organizations';

type Organization = {
  id: number;
  name: string;
  email: string;
  schema_name: string;
  created_at: string;
};

export function OrganizationsTab(_props: { email: string }) {
  const [items, setItems] = useState<Organization[]>([]);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [schemaName, setSchemaName] = useState('');
  const [schemaEdited, setSchemaEdited] = useState(false);
  const [error, setError] = useState('');
  const [formError, setFormError] = useState('');
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<Organization | null>(null);
  const [selected, setSelected] = useState<Organization | null>(null);

  async function refresh() {
    setLoading(true);
    setError('');
    try {
      setItems(await loadOrganizations());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load organizations.');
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
    setEmail('');
    setSchemaName('');
    setSchemaEdited(false);
    setFormError('');
    setCreating(true);
  }

  function openEdit(item: Organization) {
    setCreating(false);
    setEditing(item);
    setName(item.name);
    setEmail(item.email);
    setSchemaName(item.schema_name);
    setSchemaEdited(true);
    setFormError('');
  }

  function closeForm() {
    setCreating(false);
    setEditing(null);
    setFormError('');
  }

  async function onSave() {
    const nextName = name.trim();
    if (!nextName) {
      setFormError('Enter an organization name.');
      return;
    }

    setFormError('');
    try {
      if (editing) {
        const saved = await updateOrganization(editing.id, nextName, email.trim());
        if (selected?.id === editing.id) {
          setSelected(saved);
        }
      } else {
        await createOrganization(nextName, email.trim(), schemaName.trim());
      }
      closeForm();
      await refresh();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not save organization.');
    }
  }

  async function openDetails(id: number) {
    setError('');
    try {
      setSelected(await loadOrganization(id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load organization.');
    }
  }

  const schemaPreview = schemaFromName(schemaName || name);
  const formModal =
    creating || editing !== null ? (
      <View style={styles.modalBackdrop}>
        <View style={styles.modalCard}>
          <Text style={styles.panelTitle}>{editing ? 'Edit organization' : 'New organization'}</Text>
          <View style={[styles.field, { marginTop: 16 }]}>
            <Text style={styles.fieldLabel}>Name</Text>
            <TextInput
              onChangeText={value => {
                setName(value);
                if (!schemaEdited) {
                  setSchemaName(schemaFromName(value));
                }
              }}
              placeholder="Organization name"
              placeholderTextColor={colors.muted}
              style={styles.fieldInput}
              value={name}
            />
          </View>
          {editing ? (
            <View style={[styles.field, { marginTop: 12 }]}>
              <Text style={styles.fieldLabel}>Schema</Text>
              <Text style={styles.sectionLineText}>{editing.schema_name}</Text>
            </View>
          ) : (
            <View style={[styles.field, { marginTop: 12 }]}>
              <Text style={styles.fieldLabel}>Schema name</Text>
              <TextInput
                autoCapitalize="none"
                onChangeText={value => {
                  setSchemaEdited(true);
                  setSchemaName(value);
                }}
                placeholder="organization_schema"
                placeholderTextColor={colors.muted}
                style={styles.fieldInput}
                value={schemaName}
              />
              <Text style={styles.orgEmail}>
                {schemaPreview
                  ? `This creates the schema ${schemaPreview}.`
                  : 'Enter a schema name or an organization name to generate one.'}
              </Text>
            </View>
          )}
          <View style={[styles.field, { marginTop: 12 }]}>
            <Text style={styles.fieldLabel}>Email</Text>
            <TextInput
              autoCapitalize="none"
              keyboardType="email-address"
              onChangeText={setEmail}
              placeholder="billing@company.com"
              placeholderTextColor={colors.muted}
              style={styles.fieldInput}
              value={email}
            />
          </View>
          {formError ? <Text style={styles.formError}>{formError}</Text> : null}
          <View style={styles.modalActions}>
            <Pressable accessibilityRole="button" onPress={closeForm} style={styles.modalCancel}>
              <Text style={styles.sideButtonText}>Cancel</Text>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={onSave} style={styles.headerButton}>
              <Text style={styles.primaryButtonText}>{editing ? 'Save' : 'Create'}</Text>
            </Pressable>
          </View>
        </View>
      </View>
    ) : null;

  const detailsModal = selected ? (
    <View style={styles.modalBackdrop}>
      <View style={styles.modalCard}>
        <Text style={styles.panelTitle}>{selected.name}</Text>
        <Text style={styles.subtitle}>Organization details</Text>
        <Detail label="Name" value={selected.name} />
        <Detail label="Email" value={selected.email || '—'} />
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
        </View>
      </View>
    </View>
  ) : null;

  return (
    <View style={styles.page}>
      <ScrollView contentContainerStyle={styles.content}>
      <View style={styles.pageHead}>
        <View>
          <Text style={styles.hello}>Organizations</Text>
          <Text style={styles.subtitle}>Open a row to see the organization.</Text>
        </View>
        <Pressable accessibilityRole="button" onPress={openCreate} style={styles.headerButton}>
          <Text style={styles.primaryButtonText}>Create</Text>
        </Pressable>
      </View>

      <Text style={styles.panelTitle}>Organization list</Text>
      {loading ? <Text style={styles.orgEmail}>Loading...</Text> : null}
      {!loading && items.length === 0 ? (
        <View style={styles.panel}>
          <Text style={styles.orgEmail}>No organizations yet.</Text>
        </View>
      ) : null}
      {items.length > 0 ? (
        <DataTable
          columns={organizationColumns}
          onEdit={id => {
            const item = items.find(row => row.id === Number(id));
            if (item) {
              openEdit(item);
            }
          }}
          onView={id => openDetails(Number(id))}
          rows={items.map(organizationRow)}
        />
      ) : null}
      {error ? <Text style={styles.formError}>{error}</Text> : null}
      </ScrollView>
      {editing ? null : detailsModal}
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

const organizationColumns = [
  { key: 'id', label: 'Id', flex: 0.5 },
  { key: 'name', label: 'Name', flex: 1.4 },
  { key: 'email', label: 'Email', flex: 1.6 },
  { key: 'created', label: 'Created', flex: 1.1 },
];

function organizationRow(item: Organization) {
  return {
    id: String(item.id),
    name: item.name,
    email: item.email || '—',
    created: formatCreated(item.created_at),
  };
}
