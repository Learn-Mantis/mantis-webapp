import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, View, type StyleProp, type ViewStyle } from 'react-native';
import { useTheme } from '@/lib/theme';
import { T } from './Text';

type Variant = 'primary' | 'secondary' | 'soft' | 'ghost' | 'danger';
type Size = 'sm' | 'md' | 'lg';

const SIZES: Record<Size, { h: number; px: number; fs: number; r: number }> = {
  sm: { h: 36, px: 14, fs: 14, r: 10 },
  md: { h: 44, px: 18, fs: 15, r: 12 },
  lg: { h: 52, px: 22, fs: 16, r: 14 },
};

/** Buttons are verbs of 1–3 words in sentence case. */
export function Button({
  children,
  onPress,
  variant = 'primary',
  size = 'md',
  fullWidth,
  loading,
  disabled,
  icon,
  style,
}: {
  children: ReactNode;
  onPress?: () => void;
  variant?: Variant;
  size?: Size;
  fullWidth?: boolean;
  loading?: boolean;
  disabled?: boolean;
  icon?: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const { c } = useTheme();
  const s = SIZES[size];
  const off = disabled || loading;
  const look = {
    primary: { bg: c.action, fg: c.onAction, border: 'transparent', pressed: c.actionPressed },
    secondary: { bg: c.surface, fg: c.fg, border: c.line2, pressed: c.pressed },
    soft: { bg: c.actionSoft, fg: c.onActionSoft, border: 'transparent', pressed: c.actionSoft },
    ghost: { bg: 'transparent', fg: c.fg2, border: 'transparent', pressed: c.pressed },
    danger: { bg: c.surface, fg: c.onIncorrect, border: c.incorrectLine, pressed: c.incorrect },
  }[variant];
  return (
    <Pressable
      onPress={onPress}
      disabled={off}
      accessibilityRole="button"
      style={({ pressed }) => [
        {
          height: s.h,
          paddingHorizontal: s.px,
          borderRadius: s.r,
          borderWidth: 1,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 8,
          alignSelf: fullWidth ? 'stretch' : 'flex-start',
          backgroundColor: disabled && !loading ? c.sunken : pressed ? look.pressed : look.bg,
          borderColor: disabled && !loading ? 'transparent' : look.border,
          transform: [{ scale: pressed && !off ? 0.98 : 1 }],
        },
        style,
      ]}
    >
      {loading ? <ActivityIndicator size="small" color={look.fg} /> : icon}
      {typeof children === 'string' ? (
        <T size={s.fs} weight={600} color={disabled && !loading ? c.fg4 : look.fg} numberOfLines={1}>
          {children}
        </T>
      ) : (
        children
      )}
    </Pressable>
  );
}

export function IconButton({
  label,
  children,
  onPress,
  size = 44,
  variant = 'ghost',
}: {
  label: string;
  children: ReactNode;
  onPress?: () => void;
  size?: number;
  variant?: 'ghost' | 'secondary' | 'soft';
}) {
  const { c } = useTheme();
  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="button"
      onPress={onPress}
      hitSlop={6}
      style={({ pressed }) => ({
        width: size,
        height: size,
        borderRadius: 12,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: pressed ? c.hover : variant === 'secondary' ? c.surface : variant === 'soft' ? c.sunken : 'transparent',
        borderWidth: variant === 'secondary' ? 1 : 0,
        borderColor: c.line2,
        transform: [{ scale: pressed ? 0.94 : 1 }],
      })}
    >
      {children}
    </Pressable>
  );
}

/** Selected chips are ink-filled (green is reserved for "correct"). */
export function Chip({ children, active, onPress, count }: { children: string; active?: boolean; onPress?: () => void; count?: number }) {
  const { c } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      style={{
        height: 30,
        paddingHorizontal: 11,
        borderRadius: 999,
        borderWidth: 1,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        backgroundColor: active ? c.inverse : c.surface,
        borderColor: active ? c.inverse : c.line2,
      }}
    >
      <T size={13} weight={500} color={active ? c.onInverse : c.fg2}>
        {children}
      </T>
      {count != null && (
        <T size={12} mono color={active ? c.onInverse : c.fg3}>
          {count}
        </T>
      )}
    </Pressable>
  );
}

/** Switch: 44×26 track, green when on. */
export function Toggle({ value, onChange }: { value: boolean; onChange: (v: boolean) => void }) {
  const { c } = useTheme();
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityState={{ checked: value }}
      onPress={() => onChange(!value)}
      style={{ width: 44, height: 26, borderRadius: 13, padding: 3, backgroundColor: value ? c.action : c.line3 }}
    >
      <View
        style={{
          width: 20,
          height: 20,
          borderRadius: 10,
          backgroundColor: '#fff',
          transform: [{ translateX: value ? 18 : 0 }],
        }}
      />
    </Pressable>
  );
}

export function SegmentedControl<V extends string>({
  options,
  value,
  onChange,
}: {
  options: { value: V; label: string; icon?: ReactNode }[];
  value: V;
  onChange: (v: V) => void;
}) {
  const { c } = useTheme();
  return (
    <View style={{ flexDirection: 'row', gap: 2, borderRadius: 12, backgroundColor: c.sunken, padding: 3 }}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            onPress={() => onChange(o.value)}
            style={{
              flex: 1,
              height: 38,
              borderRadius: 9,
              flexDirection: 'row',
              gap: 6,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: on ? c.surface : 'transparent',
            }}
          >
            {o.icon}
            <T size={14} weight={on ? 600 : 500} tone={on ? 'fg' : 'fg3'}>
              {o.label}
            </T>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Underlined text tabs. */
export function Tabs<V extends string>({
  items,
  value,
  onChange,
}: {
  items: { value: V; label: string; count?: number }[];
  value: V;
  onChange: (v: V) => void;
}) {
  const { c } = useTheme();
  return (
    <View style={{ flexDirection: 'row', borderBottomWidth: 1, borderColor: c.line }}>
      {items.map((t) => {
        const on = t.value === value;
        return (
          <Pressable
            key={t.value}
            onPress={() => onChange(t.value)}
            style={{
              flex: 1,
              height: 44,
              marginBottom: -1,
              flexDirection: 'row',
              gap: 6,
              alignItems: 'center',
              justifyContent: 'center',
              borderBottomWidth: 2,
              borderColor: on ? c.fg : 'transparent',
            }}
          >
            <T size={15} weight={on ? 600 : 500} tone={on ? 'fg' : 'fg3'}>
              {t.label}
            </T>
            {t.count != null && (
              <T size={12} mono tone="fg3">
                {t.count}
              </T>
            )}
          </Pressable>
        );
      })}
    </View>
  );
}
