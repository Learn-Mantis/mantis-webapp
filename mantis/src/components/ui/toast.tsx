import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { Animated, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '@/lib/theme';
import { T } from './Text';

type Kind = 'success' | 'error' | 'info';
type Show = (msg: string, kind?: Kind) => void;
interface Current {
  toast: { msg: string; kind: Kind } | null;
  opacity: Animated.Value | null;
}
const ShowContext = createContext<Show>(() => {});
const CurrentContext = createContext<Current>({ toast: null, opacity: null });

/** Top-centre toast, like the web app's sonner toasts. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<Current['toast']>(null);
  const [opacity] = useState(() => new Animated.Value(0));
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const show = useCallback<Show>(
    (msg, kind = 'success') => {
      setToast({ msg, kind });
      if (timer.current) clearTimeout(timer.current);
      Animated.timing(opacity, { toValue: 1, duration: 160, useNativeDriver: false }).start();
      timer.current = setTimeout(() => {
        Animated.timing(opacity, { toValue: 0, duration: 200, useNativeDriver: false }).start(({ finished }) => finished && setToast(null));
      }, kind === 'error' ? 4000 : 2600);
    },
    [opacity],
  );
  const current = useMemo(() => ({ toast, opacity }), [toast, opacity]);

  return (
    <ShowContext.Provider value={show}>
      <CurrentContext.Provider value={current}>
        {children}
        <ToastHost />
      </CurrentContext.Provider>
    </ShowContext.Provider>
  );
}

/** Draws the current toast. Sheets render their own, since a Modal covers the page's. */
export function ToastHost() {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const { toast, opacity } = useContext(CurrentContext);
  if (!toast || !opacity) return null;
  return (
    <Animated.View
      accessibilityLiveRegion="polite"
      style={{ position: 'absolute', top: insets.top + 10, left: 16, right: 16, alignItems: 'center', opacity, pointerEvents: 'none', zIndex: 100 }}
    >
      <View
        style={{
          maxWidth: 420,
          borderRadius: 16,
          paddingHorizontal: 16,
          paddingVertical: 12,
          backgroundColor: c.surface,
          borderWidth: 1,
          borderColor: toast.kind === 'error' ? c.incorrectLine : c.line2,
          boxShadow: '0 6px 24px rgba(0,0,0,0.14)',
        }}
      >
        <T size={14} tone={toast.kind === 'error' ? 'onIncorrect' : 'fg'}>
          {toast.msg}
        </T>
      </View>
    </Animated.View>
  );
}

export function useToast() {
  return useContext(ShowContext);
}
