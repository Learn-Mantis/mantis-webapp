import { useState, type ReactNode } from 'react';
import { Pressable, ScrollView, TextInput, View, type TextInputProps } from 'react-native';
import { Check, ChevronDown, ChevronRight, Eye, EyeOff } from 'lucide-react-native';
import { FONTS, useTheme } from '@/lib/theme';
import { T } from './Text';

interface FieldProps extends Omit<TextInputProps, 'style'> {
  label: string;
  hint?: string;
  error?: string | null;
  leading?: ReactNode;
  trailing?: ReactNode;
  multiline?: boolean;
  mono?: boolean;
}

/** Labelled input with optional hint / error. */
export function TextField({ label, hint, error, leading, trailing, multiline, mono, ...props }: FieldProps) {
  const { c } = useTheme();
  const [focused, setFocused] = useState(false);
  return (
    <View style={{ gap: 6 }}>
      <T size={13} lh={19} weight={500} tone="fg2">
        {label}
      </T>
      <View
        style={{
          minHeight: multiline ? 96 : 48,
          flexDirection: 'row',
          alignItems: multiline ? 'flex-start' : 'center',
          gap: 10,
          borderRadius: 12,
          borderWidth: 1,
          borderColor: error ? c.incorrectLine : focused ? c.focus : c.line2,
          backgroundColor: c.surface,
          paddingHorizontal: 14,
          paddingVertical: multiline ? 10 : 0,
        }}
      >
        {leading}
        <TextInput
          {...props}
          multiline={multiline}
          textAlignVertical={multiline ? 'top' : 'center'}
          placeholderTextColor={c.fg4}
          onFocus={(e) => {
            setFocused(true);
            props.onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            props.onBlur?.(e);
          }}
          style={{
            flex: 1,
            minHeight: multiline ? 76 : 46,
            color: c.fg,
            fontFamily: mono ? FONTS.mono : FONTS[400],
            fontSize: mono ? 13 : 15,
            lineHeight: multiline ? 22 : undefined,
            outlineStyle: 'none',
          } as object}
        />
        {trailing}
      </View>
      {(error || hint) && (
        <T size={13} lh={19} tone={error ? 'onIncorrect' : 'fg3'}>
          {error || hint}
        </T>
      )}
    </View>
  );
}

export function PasswordField(props: Omit<FieldProps, 'secureTextEntry' | 'trailing'>) {
  const { c } = useTheme();
  const [show, setShow] = useState(false);
  return (
    <TextField
      {...props}
      secureTextEntry={!show}
      autoCapitalize="none"
      trailing={
        <Pressable accessibilityLabel={show ? 'Hide password' : 'Show password'} onPress={() => setShow((s) => !s)} hitSlop={8}>
          {show ? <EyeOff size={18} strokeWidth={1.75} color={c.fg3} /> : <Eye size={18} strokeWidth={1.75} color={c.fg3} />}
        </Pressable>
      }
    />
  );
}

/** One-tap choice row, used where the web app had <select>. */
export function ChoiceCard({
  title,
  subtitle,
  selected,
  onPress,
  icon,
  meta,
  chevron,
  disabled,
}: {
  title: string;
  subtitle?: string;
  selected?: boolean;
  onPress: () => void;
  icon?: ReactNode;
  meta?: string;
  chevron?: boolean;
  disabled?: boolean;
}) {
  const { c } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      style={({ pressed }) => ({
        opacity: disabled ? 0.5 : 1,
        minHeight: 56,
        borderRadius: 14,
        borderWidth: selected ? 1.5 : 1,
        borderColor: selected ? c.inverse : c.line2,
        backgroundColor: selected || pressed ? c.sunken : c.surface,
        paddingHorizontal: 16,
        paddingVertical: 10,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
      })}
    >
      {icon && (
        <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: selected ? c.surface : c.sunken, alignItems: 'center', justifyContent: 'center' }}>
          {icon}
        </View>
      )}
      <View style={{ flex: 1 }}>
        <T size={15} weight={500}>
          {title}
        </T>
        {subtitle && (
          <T size={13} tone="fg3">
            {subtitle}
          </T>
        )}
      </View>
      {meta && (
        <T size={13} mono tone="fg3">
          {meta}
        </T>
      )}
      {selected && <Check size={18} strokeWidth={2} color={c.fg} />}
      {chevron && <ChevronRight size={18} strokeWidth={1.75} color={c.fg4} />}
    </Pressable>
  );
}

/** A labelled picker that opens its options inline. */
export function Picker<V extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: V;
  options: { value: V; label: string }[];
  onChange: (v: V) => void;
}) {
  const { c } = useTheme();
  const [open, setOpen] = useState(false);
  const current = options.find((o) => o.value === value)?.label ?? '';
  return (
    <View style={{ gap: 6 }}>
      <T size={13} lh={19} weight={500} tone="fg2">
        {label}
      </T>
      <Pressable
        onPress={() => setOpen((o) => !o)}
        style={{ height: 48, borderRadius: 12, borderWidth: 1, borderColor: open ? c.focus : c.line2, backgroundColor: c.surface, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 8 }}
      >
        <T size={15} numberOfLines={1} style={{ flex: 1 }}>
          {current.trim()}
        </T>
        <ChevronDown size={18} strokeWidth={1.75} color={c.fg3} style={{ transform: [{ rotate: open ? '180deg' : '0deg' }] }} />
      </Pressable>
      {open && (
        <ScrollView nestedScrollEnabled keyboardShouldPersistTaps="handled" style={{ maxHeight: 280, borderRadius: 12, borderWidth: 1, borderColor: c.line2 }}>
          {options.map((o, i) => (
            <Pressable
              key={o.value}
              onPress={() => {
                onChange(o.value);
                setOpen(false);
              }}
              style={({ pressed }) => ({
                paddingHorizontal: 14,
                paddingVertical: 12,
                backgroundColor: o.value === value ? c.sunken : pressed ? c.hover : c.surface,
                borderTopWidth: i ? 1 : 0,
                borderColor: c.line,
              })}
            >
              <T size={15} weight={o.value === value ? 600 : 400}>
                {o.label}
              </T>
            </Pressable>
          ))}
        </ScrollView>
      )}
    </View>
  );
}
