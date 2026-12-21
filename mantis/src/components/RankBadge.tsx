import { View } from 'react-native';
import { getRank, RANK_TIERS, type RankTier } from '@/lib/config/ranks';
import { useTheme } from '@/lib/theme';
import { T } from './ui/Text';

/** Five ascending bars, filled up to the player's tier, plus the rank name. */
export function RankBadge({ rating, tier, size = 'sm', showRating }: { rating?: number; tier?: RankTier; size?: 'sm' | 'md'; showRating?: boolean }) {
  const { c } = useTheme();
  const resolved = tier ?? getRank(rating ?? 0);
  const level = RANK_TIERS.findIndex((t) => t.key === resolved.key) + 1;
  const md = size === 'md';
  const barH = md ? 12 : 10;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: md ? 8 : 6 }}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 2, height: barH }}>
        {[1, 2, 3, 4, 5].map((i) => (
          <View
            key={i}
            style={{ width: md ? 3 : 2.5, height: Math.round(barH * (0.4 + i * 0.12)), borderRadius: 1, backgroundColor: i <= level ? c.accent : c.line3 }}
          />
        ))}
      </View>
      <T size={md ? 14 : 12} weight={500} tone="fg2">
        {resolved.name}
      </T>
      {showRating && rating != null && (
        <T size={md ? 14 : 12} mono tone="fg3">
          {rating}
        </T>
      )}
    </View>
  );
}
