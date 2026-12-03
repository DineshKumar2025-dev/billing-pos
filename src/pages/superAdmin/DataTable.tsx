import { useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { colors, superAdminStyles as styles } from './superAdminStyles';

type Column = {
  key: string;
  label: string;
  flex: number;
};

function ActionIcon({
  label,
  symbol,
  onPress,
  danger = false,
}: {
  label: string;
  symbol: string;
  onPress: () => void;
  danger?: boolean;
}) {
  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="button"
      onPress={onPress}
      style={styles.actionIconBtn}>
      <Text style={[styles.actionIcon, danger ? styles.actionIconDanger : null]}>{symbol}</Text>
    </Pressable>
  );
}

export function DataTable({
  columns,
  rows,
  onView,
  onEdit,
  onDelete,
  onReset,
  onCreateAdmin,
  onActivate,
  onDeactivate,
  onArchive,
  filters = true,
}: {
  columns: Column[];
  rows: Array<Record<string, string>>;
  onView?: (id: string) => void;
  onEdit?: (id: string) => void;
  onDelete?: (id: string) => void;
  onReset?: (id: string) => void;
  onCreateAdmin?: (id: string) => void;
  onActivate?: (id: string) => void;
  onDeactivate?: (id: string) => void;
  onArchive?: (id: string) => void;
  filters?: boolean;
}) {
  const [query, setQuery] = useState<Record<string, string>>({});
  const showActions = Boolean(
    onView ||
      onEdit ||
      onDelete ||
      onReset ||
      onCreateAdmin ||
      onActivate ||
      onDeactivate ||
      onArchive,
  );
  const visibleRows = rows.filter(row =>
    columns.every(column => {
      const needle = (query[column.key] || '').trim().toLowerCase();
      if (!needle) {
        return true;
      }
      return String(row[column.key] || '').toLowerCase().includes(needle);
    }),
  );

  const table = (
    <View style={styles.table}>
      <View style={styles.tableHead}>
        {columns.map(column => (
          <View key={column.key} style={[styles.tableCell, { flex: column.flex }]}>
            <Text numberOfLines={1} style={styles.headCell}>
              {column.label}
            </Text>
          </View>
        ))}
        {showActions ? (
          <View style={styles.actionCell}>
            <Text numberOfLines={1} style={styles.headCell}>
              Actions
            </Text>
          </View>
        ) : null}
      </View>
      {visibleRows.map(row => (
        <View key={row.id} style={styles.tableRow}>
          {columns.map(column => (
            <View key={column.key} style={[styles.tableCell, { flex: column.flex }]}>
              <Text
                numberOfLines={1}
                style={[styles.cell, column.key === 'status' ? styles.statusValue : null]}>
                {row[column.key]}
              </Text>
            </View>
          ))}
          {showActions ? (
            <View style={styles.actionCell}>
              {onView ? (
                <ActionIcon label="View" onPress={() => onView(row.id)} symbol="◎" />
              ) : null}
              {onEdit ? (
                <ActionIcon label="Edit" onPress={() => onEdit(row.id)} symbol="✎" />
              ) : null}
              {onReset ? (
                <ActionIcon label="Reset password" onPress={() => onReset(row.id)} symbol="↻" />
              ) : null}
              {onCreateAdmin ? (
                <ActionIcon label="Admin" onPress={() => onCreateAdmin(row.id)} symbol="★" />
              ) : null}
              {onActivate && row.status && row.status !== 'active' ? (
                <ActionIcon label="Activate" onPress={() => onActivate(row.id)} symbol="▶" />
              ) : null}
              {onDeactivate &&
              (!row.status || row.status === 'active') &&
              row.status !== 'deleted' ? (
                <ActionIcon label="Deactivate" onPress={() => onDeactivate(row.id)} symbol="∅" />
              ) : null}
              {onArchive && row.status !== 'archived' && row.status !== 'deleted' ? (
                <ActionIcon danger label="Archive" onPress={() => onArchive(row.id)} symbol="⬇" />
              ) : null}
              {onDelete && row.status !== 'deleted' ? (
                <ActionIcon danger label="Delete" onPress={() => onDelete(row.id)} symbol="✕" />
              ) : null}
            </View>
          ) : null}
        </View>
      ))}
      {filters && rows.length > 0 && visibleRows.length === 0 ? (
        <Text style={styles.orgEmail}>No matching rows.</Text>
      ) : null}
    </View>
  );

  if (!filters) {
    return table;
  }

  return (
    <View>
      <View style={styles.filterBar}>
        {columns.map(column => (
          <View key={column.key} style={styles.filterField}>
            <Text style={styles.fieldLabel}>{column.label}</Text>
            <TextInput
              onChangeText={value => setQuery(current => ({ ...current, [column.key]: value }))}
              placeholder={`Filter ${column.label}`}
              placeholderTextColor={colors.muted}
              style={styles.filterInput}
              value={query[column.key] || ''}
            />
          </View>
        ))}
      </View>
      <View style={styles.panel}>{table}</View>
    </View>
  );
}
