import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { Check, X } from 'lucide-react-native';
import { useTheme } from '@/lib/theme';
import { T } from './Text';

export type OptionState = 'idle' | 'selected' | 'correct' | 'incorrect' | 'dimmed';

/** One answer row of an MCQ. Selected = ink; correct = green; wrong = clay. */
export function MCQOption({
  letter,
  children,
  state = 'idle',
  note,
  onPress,
  disabled,
}: {
  letter: string;
  children: string;
  state?: OptionState;
  /** Small trailing label, e.g. "You" / "Them". */
  note?: string;
  onPress?: () => void;
  disabled?: boolean;
}) {
  const { c } = useTheme();
  const look = {
    idle: { bg: c.surface, line: c.line2, tile: 'transparent', tileLine: c.line3, tileFg: c.fg2, fg: c.fg },
    selected: { bg: c.sunken, line: c.inverse, tile: c.inverse, tileLine: c.inverse, tileFg: c.onInverse, fg: c.fg },
    correct: { bg: c.correct, line: c.correctLine, tile: c.correctSolid, tileLine: c.correctSolid, tileFg: c.onInverse, fg: c.fg },
    incorrect: { bg: c.incorrect, line: c.incorrectLine, tile: c.incorrectSolid, tileLine: c.incorrectSolid, tileFg: c.onInverse, fg: c.fg },
    dimmed: { bg: c.surface, line: c.line, tile: 'transparent', tileLine: c.line2, tileFg: c.fg4, fg: c.fg3 },
  }[state];
  const interactive = Boolean(onPress) && (state === 'idle' || state === 'selected') && !disabled;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: state === 'selected', disabled: !interactive }}
      disabled={!interactive}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: 54,
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: 12,
        borderRadius: 14,
        borderWidth: 1,
        borderColor: look.line,
        backgroundColor: look.bg,
        paddingHorizontal: 14,
        paddingVertical: 12,
        transform: [{ scale: pressed ? 0.99 : 1 }],
      })}
    >
      <View
        style={{ width: 28, height: 28, borderRadius: 8, borderWidth: 1, alignItems: 'center', justifyContent: 'center', borderColor: look.tileLine, backgroundColor: look.tile }}
      >
        {state === 'correct' ? (
          <Check size={16} strokeWidth={2.5} color={look.tileFg} />
        ) : state === 'incorrect' ? (
          <X size={16} strokeWidth={2.5} color={look.tileFg} />
        ) : (
          <T size={13} weight={600} color={look.tileFg}>
            {letter}
          </T>
        )}
      </View>
      <T size={15} lh={22} color={look.fg} style={{ flex: 1, paddingTop: 3 }}>
        {children}
      </T>
      {note && (
        <T size={12} tone="fg3" style={{ paddingTop: 5 }}>
          {note}
        </T>
      )}
    </Pressable>
  );
}

/** Explanation panel shown after an answer is revealed. */
export function Explanation({ answerLetter, answerText, children }: { answerLetter?: string; answerText?: string; children: ReactNode }) {
  const { c } = useTheme();
  return (
    <View style={{ gap: 10, borderRadius: 16, borderWidth: 1, borderColor: c.line, backgroundColor: c.surface2, paddingHorizontal: 18, paddingVertical: 16 }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 8 }}>
        <T size={15} weight={600}>
          Explanation
        </T>
        {answerLetter && (
          <T size={13} weight={500} tone="onCorrect">
            {`Answer ${answerLetter}${answerText ? ` · ${answerText}` : ''}`}
          </T>
        )}
      </View>
      <T size={15} lh={24} tone="fg2">
        {children}
      </T>
    </View>
  );
}

/** Tick / cross square used in result lists. */
export function ResultIcon({ ok }: { ok: boolean | null | undefined }) {
  const { c } = useTheme();
  return (
    <View
      style={{ width: 22, height: 22, borderRadius: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: ok == null ? c.sunken : ok ? c.correct : c.incorrect }}
    >
      {ok == null ? null : ok ? <Check size={14} strokeWidth={2.5} color={c.onCorrect} /> : <X size={14} strokeWidth={2.5} color={c.onIncorrect} />}
    </View>
  );
}
