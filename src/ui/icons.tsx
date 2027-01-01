import Svg, { Circle, Line, Path } from 'react-native-svg';

const SHAPES = {
  minus: 'M5 12h14',
  plus: 'M12 5v14M5 12h14',
  chevron: 'M6 9.5l6 6 6-6',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  reset: 'M5.5 12a6.8 6.8 0 1 0 2.2-5M5.2 4.2v4.4h4.4',
  lap: 'M7 20.5V4.5M7 5.5h10.5l-3 3.75 3 3.75H7',
} as const;

export type IconName = keyof typeof SHAPES | 'sound' | 'bell' | 'sun';

/** Icônes au trait, même graisse partout. `off` : barrée. */
export function Icon({ name, color, size = 22, off, behind }: { name: IconName; color: string; size?: number; off?: boolean; behind?: string }) {
  const line = { stroke: color, strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', fill: 'none' } as const;
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      {name === 'sound' ? (
        <>
          <Path d="M4 9.5v5h3.5l4.5 4V5.5l-4.5 4H4z" fill={color} />
          <Path d="M15.5 9.2a4 4 0 0 1 0 5.6M18.2 6.6a7.8 7.8 0 0 1 0 10.8" {...line} />
        </>
      ) : name === 'bell' ? (
        <>
          <Path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.6 1.6H4.4L6 16.5z" fill={color} />
          <Path d="M10 20.6a2 2 0 0 0 4 0" {...line} />
        </>
      ) : name === 'sun' ? (
        <>
          <Circle cx={12} cy={12} r={4} fill={color} />
          <Path d="M12 3v2.2M12 18.8V21M3 12h2.2M18.8 12H21M5.6 5.6l1.6 1.6M16.8 16.8l1.6 1.6M5.6 18.4l1.6-1.6M16.8 7.2l1.6-1.6" {...line} />
        </>
      ) : (
        <Path d={SHAPES[name]} {...line} />
      )}
      {off ? (
        <>
          <Line x1={4.5} y1={4.5} x2={19.5} y2={19.5} stroke={behind} strokeWidth={5} />
          <Line x1={4.5} y1={4.5} x2={19.5} y2={19.5} stroke={color} strokeWidth={2} strokeLinecap="round" />
        </>
      ) : null}
    </Svg>
  );
}
