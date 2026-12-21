import { Text, type TextProps, type TextStyle } from 'react-native';
import { FONTS, useTheme, type Colors } from '@/lib/theme';

type Tone = 'fg' | 'fg2' | 'fg3' | 'fg4' | 'link' | 'onCorrect' | 'onIncorrect' | 'onHighlight' | 'onAction' | 'onActionSoft' | 'onInverse';

interface Props extends TextProps {
  size?: number;
  /** Line height; defaults to ~1.4 × size. */
  lh?: number;
  weight?: 400 | 500 | 600;
  /** Mono, tabular numerals: every score, count and interval. */
  mono?: boolean;
  tone?: Tone;
  color?: string;
  align?: TextStyle['textAlign'];
  tracking?: number;
}

/** App text: Geist, with the design system's sizes and tones. */
export function T({ size = 15, lh, weight = 400, mono, tone = 'fg', color, align, tracking, style, ...rest }: Props) {
  const { c } = useTheme();
  return (
    <Text
      {...rest}
      style={[
        {
          fontFamily: mono ? FONTS.mono : FONTS[weight],
          fontSize: size,
          lineHeight: lh ?? Math.round(size * 1.42),
          color: color ?? c[tone as keyof Colors],
          textAlign: align,
          letterSpacing: tracking,
          fontVariant: mono ? ['tabular-nums'] : undefined,
        },
        style,
      ]}
    />
  );
}
