import { useEffect, useState, type ReactNode } from 'react';
import { Animated, Easing, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { X } from 'lucide-react-native';
import { useTheme } from '@/lib/theme';
import { T } from './Text';
import { ToastHost } from './toast';

/** Bottom sheet on phones, centred panel on wide screens. Flat scrim, no blur. */
export function Sheet({
  open,
  onClose,
  title,
  children,
  footer,
}: {
  open: boolean;
  onClose: () => void;
  title?: string;
  children?: ReactNode;
  /** Pinned under the scrolling body (primary actions). */
  footer?: ReactNode;
}) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const wide = width >= 640;
  // The scrim only fades; the panel rises over it.
  const [rise] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (!open) return;
    rise.setValue(0);
    Animated.timing(rise, { toValue: 1, duration: 260, easing: Easing.bezier(0.2, 0.8, 0.2, 1), useNativeDriver: Platform.OS !== 'web' }).start();
  }, [open, rise]);
  return (
    <Modal visible={open} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'web' ? undefined : 'padding'}
        style={{ flex: 1, justifyContent: wide ? 'center' : 'flex-end', alignItems: 'center', padding: wide ? 20 : 0 }}
      >
        <Pressable onPress={onClose} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: c.scrim }} />
        <Animated.View
          accessibilityViewIsModal
          style={{
            transform: [{ translateY: rise.interpolate({ inputRange: [0, 1], outputRange: [wide ? 24 : 120, 0] }) }],
            width: '100%',
            maxWidth: 480,
            maxHeight: height * 0.88,
            flexShrink: 1,
            backgroundColor: c.surface,
            borderTopLeftRadius: 22,
            borderTopRightRadius: 22,
            borderBottomLeftRadius: wide ? 22 : 0,
            borderBottomRightRadius: wide ? 22 : 0,
            overflow: 'hidden',
          }}
        >
          {!wide && (
            <View style={{ alignItems: 'center', paddingTop: 10, paddingBottom: 4 }}>
              <View style={{ width: 36, height: 4, borderRadius: 2, backgroundColor: c.line3 }} />
            </View>
          )}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingTop: wide ? 20 : 10, paddingBottom: 4 }}>
            <T size={19} lh={26} weight={600} style={{ flex: 1 }} numberOfLines={2}>
              {title ?? ''}
            </T>
            <Pressable accessibilityLabel="Close" onPress={onClose} hitSlop={8} style={{ width: 36, height: 36, alignItems: 'center', justifyContent: 'center', borderRadius: 12 }}>
              <X size={18} strokeWidth={1.75} color={c.fg3} />
            </Pressable>
          </View>
          <ScrollView style={{ flexShrink: 1 }} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 8, paddingBottom: 16, gap: 16 }}>
            {children}
          </ScrollView>
          {footer ? (
            <View style={{ paddingHorizontal: 20, paddingTop: 4, paddingBottom: Math.max(insets.bottom, 20), gap: 8 }}>{footer}</View>
          ) : (
            <View style={{ height: insets.bottom }} />
          )}
        </Animated.View>
      </KeyboardAvoidingView>
      <ToastHost />
    </Modal>
  );
}
