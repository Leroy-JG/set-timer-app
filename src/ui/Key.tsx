import { useCallback, useEffect, useRef } from 'react';
import { Pressable, type StyleProp, type ViewStyle } from 'react-native';
import { Icon, type IconName } from './icons';
import { useTheme } from './theme';

/** Touche plate (−, +, remise à zéro, tour). `repeat` : maintenue, elle répète. */
export function Key({
  icon,
  label,
  onPress,
  repeat,
  style,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  repeat?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const theme = useTheme();
  const action = useRef(onPress);
  action.current = onPress;
  const timer = useRef<ReturnType<typeof setInterval> | undefined>(undefined);
  const release = useCallback(() => clearInterval(timer.current), []);
  useEffect(() => release, [release]);
  const hold = useCallback(() => {
    release();
    timer.current = setInterval(() => action.current(), 90);
  }, [release]);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      onLongPress={repeat ? hold : undefined}
      onPressOut={release}
      delayLongPress={350}
      style={({ pressed }) => [
        { height: 44, minWidth: 44, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.key, opacity: pressed ? 0.6 : 1 },
        style,
      ]}
    >
      <Icon name={icon} color={theme.text} size={20} />
    </Pressable>
  );
}
