import type { ReactNode } from 'react';
import { Pressable, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { ArrowDownRight, ArrowUpRight, ChevronRight, Timer as TimerIcon } from 'lucide-react-native';
import { useTheme } from '@/lib/theme';
import { T } from './Text';

/** White card, 1px subtle border, 16px radius, no shadow at rest. */
export function Card({
  children,
  style,
  onPress,
  sunken,
  flush,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  onPress?: () => void;
  sunken?: boolean;
  /** No padding (for lists of rows). */
  flush?: boolean;
}) {
  const { c } = useTheme();
  const base: ViewStyle = {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: sunken ? 'transparent' : c.line,
    backgroundColor: sunken ? c.sunken : c.surface,
    padding: flush ? 0 : 16,
    overflow: 'hidden',
  };
  if (!onPress) return <View style={[base, style]}>{children}</View>;
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [base, { borderColor: pressed ? c.line3 : base.borderColor, transform: [{ scale: pressed ? 0.995 : 1 }] }, style]}
    >
      {children}
    </Pressable>
  );
}

/** Settings, decks, leaderboard and history rows. */
export function ListRow({
  icon,
  leading,
  title,
  titleLines = 1,
  subtitle,
  trailing,
  chevron,
  onPress,
  divider,
  highlight,
  indent = 0,
}: {
  icon?: ReactNode;
  leading?: ReactNode;
  title: string;
  /** Lines the title may wrap to. */
  titleLines?: number;
  subtitle?: string | null;
  trailing?: ReactNode;
  chevron?: boolean;
  onPress?: () => void;
  divider?: boolean;
  highlight?: boolean;
  indent?: number;
}) {
  const { c } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      style={({ pressed }) => ({
        minHeight: 56,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        paddingLeft: 16 + indent * 18,
        paddingRight: 16,
        paddingVertical: 10,
        backgroundColor: highlight ? c.actionSoft : pressed ? c.hover : 'transparent',
        borderBottomWidth: divider ? 1 : 0,
        borderColor: c.line,
      })}
    >
      {icon && (
        <View style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: c.sunken, alignItems: 'center', justifyContent: 'center' }}>
          {icon}
        </View>
      )}
      {leading}
      <View style={{ flex: 1, minWidth: 0 }}>
        <T size={15} lh={titleLines > 1 ? 20 : 22} weight={500} numberOfLines={titleLines}>
          {title}
        </T>
        {subtitle ? (
          <T size={13} lh={18} tone="fg3" numberOfLines={1}>
            {subtitle}
          </T>
        ) : null}
      </View>
      {trailing != null && <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>{trailing}</View>}
      {chevron && <ChevronRight size={18} strokeWidth={1.75} color={c.fg4} />}
    </Pressable>
  );
}

export function StatTile({ label, value, unit, icon, style }: { label: string; value: string | number; unit?: string; icon?: ReactNode; style?: StyleProp<ViewStyle> }) {
  const { c } = useTheme();
  return (
    <View style={[{ flex: 1, minWidth: 0, gap: 10, borderRadius: 16, borderWidth: 1, borderColor: c.line, backgroundColor: c.surface, padding: 16 }, style]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        {icon}
        <T size={13} lh={18} weight={500} tone="fg3" numberOfLines={1}>
          {label}
        </T>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6, flexWrap: 'wrap' }}>
        <T size={28} lh={32} mono tracking={-0.8}>
          {value}
        </T>
        {unit && (
          <T size={13} tone="fg3">
            {unit}
          </T>
        )}
      </View>
    </View>
  );
}

/** Empty state: an icon in a sunken circle, a title and one line. */
export function EmptyState({ icon, title, body, action, compact }: { icon: ReactNode; title: string; body?: string; action?: ReactNode; compact?: boolean }) {
  const { c } = useTheme();
  return (
    <View style={{ alignItems: 'center', gap: 6, paddingHorizontal: compact ? 16 : 24, paddingVertical: compact ? 24 : 48 }}>
      <View style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: c.sunken, alignItems: 'center', justifyContent: 'center', marginBottom: 10 }}>
        {icon}
      </View>
      <T size={17} lh={24} weight={600} align="center">
        {title}
      </T>
      {body && (
        <T size={14} lh={21} tone="fg3" align="center" style={{ maxWidth: 300 }}>
          {body}
        </T>
      )}
      {action && <View style={{ marginTop: 16 }}>{action}</View>}
    </View>
  );
}

export function Skeleton({ width = '100%', height = 14, radius = 6 }: { width?: number | `${number}%`; height?: number; radius?: number }) {
  const { c } = useTheme();
  return <View style={{ width, height, borderRadius: radius, backgroundColor: c.skeleton }} />;
}

export function ProgressBar({ progress, height = 6, tone = 'accent' }: { progress: number; height?: number; tone?: 'accent' | 'neutral' | 'highlight' }) {
  const { c } = useTheme();
  const pct = Math.min(100, Math.max(0, progress));
  const fill = tone === 'neutral' ? c.fg : tone === 'highlight' ? c.highlight : c.accent;
  return (
    <View style={{ height, borderRadius: 999, backgroundColor: c.track, overflow: 'hidden' }}>
      <View style={{ width: `${pct}%`, height: '100%', borderRadius: 999, backgroundColor: fill }} />
    </View>
  );
}

export function ProgressRing({ progress, size = 72, stroke = 6, color, children }: { progress: number; size?: number; stroke?: number; color?: string; children?: ReactNode }) {
  const { c } = useTheme();
  const r = (size - stroke) / 2;
  const circ = 2 * Math.PI * r;
  const pct = Math.min(100, Math.max(0, progress));
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size} style={{ position: 'absolute', transform: [{ rotate: '-90deg' }] }}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={c.track} strokeWidth={stroke} fill="none" />
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          // A round cap would draw a dot at 0%.
          stroke={pct > 0 ? (color ?? c.accent) : 'none'}
          strokeWidth={stroke}
          fill="none"
          strokeLinecap="round"
          strokeDasharray={`${circ}`}
          strokeDashoffset={circ * (1 - pct / 100)}
        />
      </Svg>
      <View style={{ flexDirection: 'row', alignItems: 'baseline' }}>{children}</View>
    </View>
  );
}

export type Segment = 'correct' | 'incorrect' | 'current' | 'skipped' | 'pending';

/** One bar per question. */
export function SegmentBar({ segments }: { segments: Segment[] }) {
  const { c } = useTheme();
  const color = { correct: c.correctSolid, incorrect: c.incorrectSolid, current: c.fg, skipped: c.line3, pending: c.track };
  return (
    <View style={{ flexDirection: 'row', gap: segments.length > 20 ? 2 : 3 }}>
      {segments.map((s, i) => (
        <View key={i} style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: color[s] }} />
      ))}
    </View>
  );
}

/** Signed rating change: green up, clay down. */
export function RatingDelta({ value, size = 'md', showIcon = true }: { value: number; size?: 'sm' | 'md' | 'lg'; showIcon?: boolean }) {
  const { c } = useTheme();
  const fs = size === 'lg' ? 28 : size === 'sm' ? 12 : 14;
  const color = value > 0 ? c.onCorrect : value < 0 ? c.onIncorrect : c.fg3;
  const Icon = value > 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: size === 'lg' ? 6 : 3 }}>
      {showIcon && value !== 0 && <Icon size={size === 'lg' ? 22 : fs + 2} strokeWidth={2} color={color} />}
      <T size={fs} mono color={color}>
        {value > 0 ? `+${value}` : value < 0 ? `−${Math.abs(value)}` : '±0'}
      </T>
    </View>
  );
}

export function mmss(seconds: number) {
  const s = Math.max(0, Math.ceil(seconds));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

/** Countdown. Low time turns honey (never red). */
export function Countdown({ seconds, total, ring, warnAt = 10 }: { seconds: number; total?: number; ring?: boolean; warnAt?: number }) {
  const { c } = useTheme();
  const warn = seconds <= warnAt;
  if (ring) {
    return (
      <ProgressRing progress={total ? (seconds / total) * 100 : 100} size={40} stroke={3.5} color={warn ? c.highlight : c.fg}>
        <T size={13} mono tone={warn ? 'onHighlight' : 'fg'}>
          {Math.max(0, Math.ceil(seconds))}
        </T>
      </ProgressRing>
    );
  }
  return (
    <View
      accessibilityRole="timer"
      style={{ height: 32, flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 16, paddingHorizontal: 12, backgroundColor: warn ? c.highlightSoft : c.sunken }}
    >
      <TimerIcon size={16} strokeWidth={1.75} color={warn ? c.onHighlight : c.fg2} />
      <T size={14} mono tone={warn ? 'onHighlight' : 'fg2'}>
        {mmss(seconds)}
      </T>
    </View>
  );
}

const TONES: [string, string][] = [
  ['#E2EBDA', '#2F5A2A'],
  ['#ECE5D5', '#5E4E2A'],
  ['#DDE6EC', '#34505F'],
  ['#F0E0D8', '#7A3B28'],
  ['#E5E2EC', '#4A4160'],
  ['#E0E8E2', '#3E5446'],
];

function hash(s: string) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

/** Pseudonymous avatar: initials on a muted tone picked from the name. */
export function Avatar({ name, size = 40 }: { name: string; size?: number }) {
  const clean = name.replace(/^Guest-/, '').replace(/[^a-zA-Z0-9]/g, '');
  const [bg, fg] = TONES[hash(name) % TONES.length];
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }}>
      <T size={Math.round(size * 0.38)} lh={Math.round(size * 0.5)} weight={600} color={fg}>
        {(clean.slice(0, 2) || '?').toUpperCase()}
      </T>
    </View>
  );
}

/** Section heading inside a page. */
export function H2({ children }: { children: string }) {
  return (
    <T size={15} weight={600} style={{ marginTop: 8 }}>
      {children}
    </T>
  );
}
