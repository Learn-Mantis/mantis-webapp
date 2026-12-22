import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, RefreshControl, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import { ArrowLeft, X } from 'lucide-react-native';
import mark from '@/assets/brand/mantis-mark.png';
import { useTheme } from '@/lib/theme';
import { IconButton } from './controls';
import { T } from './Text';

/** Calm reading column: 20px gutter, capped at 720px. */
export function Page({
  children,
  refreshing,
  onRefresh,
  focus,
  narrow,
  footer,
}: {
  children: ReactNode;
  refreshing?: boolean;
  onRefresh?: () => void;
  /** Focus mode: no tab bar below. */
  focus?: boolean;
  /** 440px column (auth, landing). */
  narrow?: boolean;
  /** Pinned under the scrolling content. */
  footer?: ReactNode;
}) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const maxWidth = narrow ? 440 : 720;
  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'web' ? undefined : 'padding'} style={{ flex: 1, backgroundColor: c.app }}>
    <ScrollView
      style={{ flex: 1 }}
      keyboardShouldPersistTaps="handled"
      refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor={c.fg3} /> : undefined}
      contentContainerStyle={{
        width: '100%',
        maxWidth,
        alignSelf: 'center',
        paddingHorizontal: 20,
        paddingTop: insets.top + 16,
        paddingBottom: (focus && !footer ? insets.bottom : 0) + (focus ? 32 : 24),
        gap: 16,
      }}
    >
      {children}
    </ScrollView>
    {/* Scrolled content must not show through behind the clock. */}
    {insets.top > 0 && <View style={{ position: 'absolute', top: 0, left: 0, right: 0, height: insets.top, backgroundColor: c.app }} />}
    {footer && (
      <View style={{ width: '100%', maxWidth, alignSelf: 'center', gap: 8, paddingHorizontal: 20, paddingTop: 12, paddingBottom: Math.max(insets.bottom, 20) }}>{footer}</View>
    )}
    </KeyboardAvoidingView>
  );
}

/** Big page title for tab roots, or a 56px bar with back / close for stacked screens. */
export function TopBar({
  title,
  subtitle,
  onBack,
  backIcon = 'back',
  actions,
  large,
}: {
  title?: string;
  subtitle?: string;
  onBack?: () => void;
  backIcon?: 'back' | 'x';
  actions?: ReactNode;
  large?: boolean;
}) {
  const { c } = useTheme();
  if (large) {
    return (
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 12, paddingTop: 4 }}>
        <View style={{ flex: 1 }}>
          <T size={26} lh={32} weight={600} tracking={-0.5}>
            {title}
          </T>
          {subtitle && (
            <T size={14} tone="fg3" style={{ marginTop: 2 }}>
              {subtitle}
            </T>
          )}
        </View>
        {actions && <View style={{ flexDirection: 'row', alignItems: 'center' }}>{actions}</View>}
      </View>
    );
  }
  return (
    <View style={{ height: 56, flexDirection: 'row', alignItems: 'center', gap: 4, marginHorizontal: -8 }}>
      {onBack ? (
        <IconButton label={backIcon === 'x' ? 'Close' : 'Back'} onPress={onBack}>
          {backIcon === 'x' ? <X size={20} strokeWidth={1.75} color={c.fg2} /> : <ArrowLeft size={20} strokeWidth={1.75} color={c.fg2} />}
        </IconButton>
      ) : (
        <View style={{ width: 8 }} />
      )}
      <View style={{ flex: 1, minWidth: 0 }}>
        {title && (
          <T size={16} lh={22} weight={600} numberOfLines={1}>
            {title}
          </T>
        )}
        {subtitle && (
          <T size={12} tone="fg3" numberOfLines={1}>
            {subtitle}
          </T>
        )}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>{actions}</View>
    </View>
  );
}

/** The pixel mantis mark + wordmark. Never recolour the mark. */
export function Logo({ size = 20 }: { size?: number }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <Image source={mark} alt="" style={{ width: size, height: size }} contentFit="contain" />
      <T size={Math.max(17, Math.round(size * 0.72))} weight={600} tracking={-0.4}>
        Mantis
      </T>
    </View>
  );
}
