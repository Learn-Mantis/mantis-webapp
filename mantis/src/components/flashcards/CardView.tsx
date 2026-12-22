import { useMemo } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { useTheme } from '@/lib/theme';
import type { StudyCard } from '@/features/flashcards/api';
import { cardDocument } from '@/features/flashcards/card-html';
import { withLocalMedia } from '@/features/flashcards/offline-files';

interface Props {
  card: StudyCard;
  side: 'front' | 'back';
  /** Tapping the card (not a link or audio control) flips it. */
  onTap?: () => void;
}

// Report taps on the card body, but leave links, audio and hint toggles alone.
const TAP_JS = `
document.addEventListener('click', function (e) {
  var t = e.target;
  while (t) { if (t.tagName === 'A' || t.tagName === 'AUDIO' || t.tagName === 'DETAILS' || t.tagName === 'SUMMARY') return; t = t.parentElement; }
  window.ReactNativeWebView.postMessage('tap');
});
true;`;

/** Renders an Anki card's HTML (Android / iOS). */
export function CardView({ card, side, onTap }: Props) {
  const { c, theme } = useTheme();
  const html = useMemo(() => withLocalMedia(cardDocument(card, side, c, theme === 'dark')), [card, side, c, theme]);
  return (
    <View style={styles.wrap}>
      <WebView
        originWhitelist={['*']}
        source={{ html, baseUrl: '' }}
        style={styles.web}
        containerStyle={styles.web}
        injectedJavaScript={TAP_JS}
        onMessage={(e) => e.nativeEvent.data === 'tap' && onTap?.()}
        mixedContentMode="always"
        setSupportMultipleWindows={false}
        // Links open in the browser, never inside the card.
        onShouldStartLoadWithRequest={(r) => {
          if (!/^https?:/i.test(r.url)) return true;
          Linking.openURL(r.url).catch(() => {});
          return false;
        }}
        showsVerticalScrollIndicator={false}
        mediaPlaybackRequiresUserAction={false}
        androidLayerType="hardware"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, overflow: 'hidden' },
  web: { flex: 1, backgroundColor: 'transparent' },
});
