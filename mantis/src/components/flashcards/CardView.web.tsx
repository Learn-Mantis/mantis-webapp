import { useEffect, useMemo, useRef } from 'react';
import { View } from 'react-native';
import { useTheme } from '@/lib/theme';
import type { StudyCard } from '@/features/flashcards/api';
import { cardDocument } from '@/features/flashcards/card-html';

interface Props {
  card: StudyCard;
  side: 'front' | 'back';
  onTap?: () => void;
}

/**
 * Renders an Anki card's HTML (web). A sandboxed iframe keeps the deck's CSS
 * from leaking into the app; scripts in cards don't run.
 */
export function CardView({ card, side, onTap }: Props) {
  const { c, theme } = useTheme();
  const html = useMemo(() => cardDocument(card, side, c, theme === 'dark'), [card, side, c, theme]);
  const tapRef = useRef(onTap);
  useEffect(() => {
    tapRef.current = onTap;
  });

  return (
    <View style={{ flex: 1 }}>
      <iframe
        title="Flashcard"
        srcDoc={html}
        sandbox="allow-same-origin allow-popups"
        style={{ flex: 1, width: '100%', height: '100%', border: 0, background: 'transparent' }}
        onLoad={(e) => {
          const doc = (e.currentTarget as HTMLIFrameElement).contentDocument;
          doc?.addEventListener('click', (ev) => {
            const el = ev.target as HTMLElement | null;
            if (el?.closest('a,audio,details,summary')) return;
            tapRef.current?.();
          });
        }}
      />
    </View>
  );
}
