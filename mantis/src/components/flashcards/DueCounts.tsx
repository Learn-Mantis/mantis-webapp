import { View } from 'react-native';
import { T } from '@/components/ui/Text';
import { useTheme } from '@/lib/theme';

/** Anki's three numbers: new (blue), learning (red), due reviews (green). Zero is dimmed. */
export function DueCounts({ due, size = 13 }: { due: { new: number; learn: number; review: number }; size?: number }) {
  const { c } = useTheme();
  const cell = (n: number, color: string) => (
    <T size={size} mono color={n ? color : c.fg4} style={{ minWidth: size * 2, textAlign: 'right' }}>
      {n}
    </T>
  );
  return (
    <View style={{ flexDirection: 'row', gap: 6 }}>
      {cell(due.new, c.onInfo)}
      {cell(due.learn, c.onIncorrect)}
      {cell(due.review, c.onCorrect)}
    </View>
  );
}
