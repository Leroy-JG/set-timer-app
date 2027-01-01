import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import type { Config, Field } from '../domain/modes';
import { digitsToSeconds, formatDigits, formatDuration, typedDigits } from '../domain/timeEntry';
import { Key } from './Key';
import { setPendingEdit } from './pendingEdit';
import { FONT, useTheme } from './theme';

/**
 * Valeur saisie au clavier. Le champ de saisie est invisible et posé sur l'affichage ; le premier chiffre tapé remplace l'ancienne valeur.
 * Une durée se tape chiffre après chiffre, comme sur un four à micro-ondes : 0 1 3 0 donne 01:30 (voir `timeEntry`). Validée en quittant le
 * champ, avec la touche « OK », ou quand on appuie sur « GO » alors qu'on est encore dedans (voir `pendingEdit`).
 */
function Entry({ field, value, onCommit }: { field: Field; value: number; onCommit: (value: number) => void }) {
  const theme = useTheme();
  const time = field.type === 'time';
  const [typed, setTyped] = useState<string | null>(null); // null = rien tapé depuis le focus
  const [focused, setFocused] = useState(false);
  const typedRef = useRef<string | null>(null);
  const commitRef = useRef(onCommit);
  commitRef.current = onCommit;
  const input = useRef<TextInput>(null);

  const text = typed ?? '';
  const shown = typed === null ? (time ? formatDuration(value) : String(value)) : time ? formatDigits(typed) : typed || '0';

  const commit = useCallback(() => {
    const now = typedRef.current;
    typedRef.current = null;
    setTyped(null);
    setFocused(false);
    if (now) commitRef.current(time ? digitsToSeconds(now) : parseInt(now, 10));
  }, [time]);

  // Chiffres non validés : « GO » les valide avant de lancer le chrono.
  const dirty = !!typed;
  useEffect(() => {
    if (!dirty) return;
    setPendingEdit(field.key, () => {
      commit();
      input.current?.blur();
    });
    return () => setPendingEdit(field.key, null);
  }, [dirty, field.key, commit]);

  const onChangeText = useCallback(
    (raw: string) => {
      const digits = time ? typedDigits(raw) : raw.replace(/\D/g, '').slice(-2);
      typedRef.current = digits;
      setTyped(digits);
    },
    [time],
  );

  return (
    <View style={[styles.entry, { borderBottomColor: focused ? theme.action : 'transparent' }]}>
      <Text numberOfLines={1} style={[styles.value, { color: focused && typed === null ? theme.muted : theme.text }]}>
        {shown}
      </Text>
      <TextInput
        ref={input}
        accessibilityLabel={time ? `${field.label}, minutes et secondes` : `${field.label}, nombre`}
        accessibilityValue={{ text: shown }}
        value={text}
        onChangeText={onChangeText}
        onFocus={() => setFocused(true)}
        onBlur={commit}
        onSubmitEditing={commit}
        keyboardType="number-pad"
        returnKeyType="done"
        caretHidden
        selection={{ start: text.length, end: text.length }}
        style={styles.input}
      />
    </View>
  );
}

const ROW = 92;
const GAP = 12;
const columnsFor = (count: number) => (count === 4 ? 2 : Math.min(count, 3));

/** Hauteur de la grille, pour dimensionner le cadran avec ce qui reste. */
export function fieldsHeight(count: number): number {
  const rows = count === 0 ? 0 : Math.ceil(count / columnsFor(count));
  return rows * ROW + Math.max(0, rows - 1) * GAP;
}

/** Réglages de l'écran, modifiables à tout moment (en changer un remet ce chrono à zéro). */
export const Fields = memo(function Fields({
  fields,
  config,
  onSet,
  onNudge,
}: {
  fields: Field[];
  config: Config;
  onSet: (key: string, value: number) => void;
  onNudge: (key: string, direction: 1 | -1) => void;
}) {
  const theme = useTheme();
  const columns = columnsFor(fields.length);
  const rows = Array.from({ length: Math.ceil(fields.length / Math.max(1, columns)) }, (_, i) => fields.slice(i * columns, (i + 1) * columns));
  return (
    <View style={{ gap: GAP, alignSelf: 'stretch' }}>
      {rows.map((row) => (
        <View key={row[0]!.key} style={{ flexDirection: 'row', gap: GAP }}>
          {row.map((field) => (
            <View key={field.key} style={styles.cell}>
              <Text numberOfLines={1} style={[styles.label, { color: theme.muted }]}>
                {field.label}
              </Text>
              <Entry field={field} value={config[field.key] ?? field.initial} onCommit={(v) => onSet(field.key, v)} />
              <View style={{ flexDirection: 'row', gap: 2, alignSelf: 'stretch' }}>
                <Key icon="minus" repeat label={`${field.label} : moins`} onPress={() => onNudge(field.key, -1)} style={styles.left} />
                <Key icon="plus" repeat label={`${field.label} : plus`} onPress={() => onNudge(field.key, 1)} style={styles.right} />
              </View>
            </View>
          ))}
        </View>
      ))}
    </View>
  );
});

const styles = StyleSheet.create({
  cell: { flex: 1, height: ROW, alignItems: 'center', justifyContent: 'space-between' },
  label: { fontFamily: FONT.semibold, fontSize: 12, lineHeight: 14 },
  entry: { alignSelf: 'stretch', height: 38, alignItems: 'center', justifyContent: 'center', borderBottomWidth: 2 },
  value: { fontFamily: FONT.digits, fontSize: 32, lineHeight: 36, fontVariant: ['tabular-nums'] },
  input: { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, opacity: 0 },
  left: { flex: 1, height: 36, borderTopRightRadius: 0, borderBottomRightRadius: 0 },
  right: { flex: 1, height: 36, borderTopLeftRadius: 0, borderBottomLeftRadius: 0 },
});
