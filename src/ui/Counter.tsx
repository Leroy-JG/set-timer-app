import { memo } from 'react';
import { Text, View } from 'react-native';
import { Key } from './Key';
import { FONT, useTheme } from './theme';

/** Petit compteur libre (tours, répétitions…) : − / + et remise à zéro. Indépendant du chrono, un par écran. */
export const Counter = memo(function Counter({ value, onAdd, onReset }: { value: number; onAdd: (delta: number) => void; onReset: () => void }) {
  const theme = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', alignSelf: 'stretch', height: 44, gap: 8 }}>
      <Text style={{ flex: 1, color: theme.muted, fontFamily: FONT.semibold, fontSize: 14 }}>Compteur</Text>
      <Key icon="reset" label="Remettre le compteur à zéro" onPress={onReset} style={{ backgroundColor: 'transparent' }} />
      <Key icon="minus" label="Compteur : moins" onPress={() => onAdd(-1)} />
      <Text
        accessibilityLabel={`Compteur : ${value}`}
        numberOfLines={1}
        style={{ width: 54, textAlign: 'center', color: theme.text, fontFamily: FONT.digits, fontSize: 32, lineHeight: 38, fontVariant: ['tabular-nums'] }}
      >
        {value}
      </Text>
      <Key icon="plus" label="Compteur : plus" onPress={() => onAdd(1)} style={{ width: 72 }} />
    </View>
  );
});
