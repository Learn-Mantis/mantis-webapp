import { router } from 'expo-router';
import { Swords, Trophy } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { RankBadge } from '@/components/RankBadge';
import { Button } from '@/components/ui/controls';
import { Page, TopBar } from '@/components/ui/Page';
import { Card, EmptyState, StatTile } from '@/components/ui/surfaces';
import { T } from '@/components/ui/Text';
import { battleApi, type BattleProfile } from '@/features/battle/api';
import { useTheme } from '@/lib/theme';

/**
 * Battles stay on the website for now: the app shows your battle profile, and
 * the full battle flow (matchmaking, bots, challenge links) is the next port.
 */
export default function BattleScreen() {
  const { c } = useTheme();
  const [p, setP] = useState<BattleProfile | null>(null);

  useEffect(() => {
    battleApi.ensureProfile().then(setP).catch(() => {});
  }, []);

  return (
    <Page>
      <TopBar large title="Battle" />
      {p && (
        <Card style={{ gap: 12 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <T size={17} weight={600}>
              {p.username}
            </T>
            <RankBadge rating={p.rating} size="md" showRating />
          </View>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <StatTile label="Games" value={p.games} />
            <StatTile label="Wins" value={p.wins} />
            <StatTile label="Best" value={p.highest_rating} />
          </View>
        </Card>
      )}
      <Card>
        <EmptyState
          icon={<Swords size={24} strokeWidth={1.75} color={c.fg3} />}
          title="Battles are coming to the app"
          body="Play 1v1 battles on the Mantis website for now. Your rating and games are the same account."
          action={
            <Button variant="secondary" onPress={() => router.push('/leaderboard')} icon={<Trophy size={18} strokeWidth={1.75} color={c.fg} />}>
              Leaderboard
            </Button>
          }
        />
      </Card>
    </Page>
  );
}
