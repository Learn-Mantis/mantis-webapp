import { Bot as BotIcon, Check } from 'lucide-react-native';
import { View } from 'react-native';
import { Avatar } from '@/components/ui/surfaces';
import { T } from '@/components/ui/Text';
import type { BattleState } from '@/features/battle/api';
import { useTheme } from '@/lib/theme';

export function battleTag(state: Pick<BattleState, 'kind' | 'rated'>): string {
  if (state.kind === 'bot') return 'Practice';
  if (state.kind === 'challenge') return state.rated ? 'Ranked challenge' : 'Friendly challenge';
  return state.rated ? 'Ranked' : 'Friendly';
}

export function BotAvatar({ size = 36 }: { size?: number }) {
  const { c } = useTheme();
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: c.sunken, alignItems: 'center', justifyContent: 'center' }}>
      <BotIcon size={Math.round(size * 0.5)} strokeWidth={1.75} color={c.fg2} />
    </View>
  );
}

export function PlayerScore({
  name,
  avatarName,
  score,
  bot,
  done,
  note,
  right,
}: {
  name: string;
  /** Name the avatar initials come from (defaults to `name`). */
  avatarName?: string;
  score: number | null;
  bot?: boolean;
  done?: boolean;
  note?: string;
  right?: boolean;
}) {
  const { c } = useTheme();
  return (
    <View style={{ flex: 1, minWidth: 0, flexDirection: right ? 'row-reverse' : 'row', alignItems: 'center', gap: 10 }}>
      {bot ? <BotAvatar /> : <Avatar name={avatarName ?? name} size={36} />}
      <View style={{ flexShrink: 1, minWidth: 0, alignItems: right ? 'flex-end' : 'flex-start' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, maxWidth: '100%' }}>
          <T size={13} tone="fg2" numberOfLines={1} style={{ flexShrink: 1 }}>
            {name}
          </T>
          {done && <Check size={13} strokeWidth={2.5} color={c.onCorrect} />}
        </View>
        <T size={21} lh={26} mono>
          {score ?? '–'}
        </T>
        {note && (
          <T size={11} tone="fg3">
            {note}
          </T>
        )}
      </View>
    </View>
  );
}
