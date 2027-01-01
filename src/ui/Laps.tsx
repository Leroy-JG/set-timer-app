import { memo } from 'react';
import { Text, View } from 'react-native';
import { formatLap } from '../domain/timer';
import { FONT, useTheme } from './theme';

/** Tours du chronomètre, le dernier en haut : durée du tour, puis temps total. */
export const Laps = memo(function Laps({ laps }: { laps: number[] }) {
  const theme = useTheme();
  const digits = { fontFamily: FONT.digits, fontSize: 20, lineHeight: 30, fontVariant: ['tabular-nums' as const] };
  return (
    <View style={{ alignSelf: 'stretch' }}>
      {laps
        .map((at, i) => ({ n: i + 1, lap: at - (laps[i - 1] ?? 0), at }))
        .reverse()
        .map(({ n, lap, at }) => (
          <View key={n} style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Text style={{ color: theme.muted, fontFamily: FONT.semibold, fontSize: 14, lineHeight: 30, width: 70 }}>{`Tour ${n}`}</Text>
            <Text style={[digits, { color: theme.text }]}>{formatLap(lap)}</Text>
            <Text style={[digits, { color: theme.muted, width: 90, textAlign: 'right' }]}>{formatLap(at)}</Text>
          </View>
        ))}
    </View>
  );
});
