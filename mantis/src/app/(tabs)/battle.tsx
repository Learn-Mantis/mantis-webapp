import { router, useFocusEffect, type Href } from 'expo-router';
import { Link2, Swords, Trophy } from 'lucide-react-native';
import { useCallback, useState } from 'react';
import { View } from 'react-native';
import { BotAvatar } from '@/components/battle/shared';
import { RankBadge } from '@/components/RankBadge';
import { Button, IconButton } from '@/components/ui/controls';
import { TextField } from '@/components/ui/Field';
import { Page, TopBar } from '@/components/ui/Page';
import { Sheet } from '@/components/ui/Sheet';
import { Avatar, Card, EmptyState, H2, ListRow, RatingDelta, Skeleton } from '@/components/ui/surfaces';
import { T } from '@/components/ui/Text';
import { ensurePlayer } from '@/features/auth/guest';
import { useSession } from '@/features/auth/session';
import { battleApi, challengeToken, type BattleLogItem, type BattleProfile } from '@/features/battle/api';
import { playPath } from '@/features/battle/use-start-battle';
import { BATTLE_MODES } from '@/lib/config/battle-modes';
import { getNextRank, STARTING_RATING } from '@/lib/config/ranks';
import { categoryLabel } from '@/lib/config/subjects';
import { useTheme } from '@/lib/theme';

function timeAgo(iso: string): string {
  const sec = Math.floor((Date.now() - Date.parse(iso)) / 1000);
  if (sec < 60) return 'just now';
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  return hr < 24 ? `${hr}h ago` : `${Math.floor(hr / 24)}d ago`;
}

function logTitle(item: BattleLogItem): string {
  if (item.kind === 'challenge' && item.role === 'host') {
    const n = item.challengers ?? 0;
    return `Your challenge · ${n} ${n === 1 ? 'friend' : 'friends'}`;
  }
  if (item.kind === 'challenge') return `${item.opponent?.username ?? 'Someone'}’s challenge`;
  if (item.kind === 'bot') return `${item.opponent?.username ?? 'Bot'} bot`;
  return item.opponent?.username ?? 'Opponent';
}

function LogRow({ item, divider }: { item: BattleLogItem; divider: boolean }) {
  const showOpp = item.opponent && !(item.kind === 'challenge' && item.role === 'host');
  const result = !item.finished
    ? 'Unfinished'
    : item.outcome === 'win'
      ? 'Won'
      : item.outcome === 'loss'
        ? 'Lost'
        : item.outcome === 'draw'
          ? 'Draw'
          : item.kind === 'challenge'
            ? 'Shared'
            : 'Waiting';
  return (
    <ListRow
      divider={divider}
      onPress={() => router.push(playPath(item.battle_id))}
      leading={item.kind === 'bot' ? <BotAvatar size={36} /> : <Avatar name={logTitle(item)} size={36} />}
      title={logTitle(item)}
      subtitle={`${categoryLabel(item.category_id)} · ${BATTLE_MODES[item.mode].label} · ${item.kind === 'bot' ? 'Practice' : item.rated ? 'Ranked' : 'Friendly'} · ${timeAgo(item.played_at)}`}
      trailing={
        <View style={{ alignItems: 'flex-end', gap: 2 }}>
          <T size={15} mono>
            {`${item.score}${showOpp ? ` – ${item.opponent?.score}` : ''}`}
          </T>
          {item.rated && item.rating_delta ? (
            <RatingDelta value={item.rating_delta} size="sm" showIcon={false} />
          ) : (
            <T size={12} tone={item.outcome === 'loss' ? 'onIncorrect' : 'fg3'}>
              {result}
            </T>
          )}
        </View>
      }
    />
  );
}

export default function BattleScreen() {
  const { c } = useTheme();
  const { sessionUser, loading } = useSession();
  const [profile, setProfile] = useState<BattleProfile | null>(null);
  const [log, setLog] = useState<BattleLogItem[] | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [joining, setJoining] = useState(false);
  const [link, setLink] = useState('');
  const userId = sessionUser?.id;

  // Only touch the server for people who already have a session; visitors get
  // a guest session when they start their first battle.
  const load = useCallback(async () => {
    if (!userId) return;
    await Promise.all([ensurePlayer().then(setProfile).catch(() => {}), battleApi.myBattles(20).then(setLog).catch(() => setLog((l) => l ?? []))]);
  }, [userId]);
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const me = userId ? profile : null;
  const battles = userId ? log : [];
  const rating = me?.rating ?? STARTING_RATING;
  const next = getNextRank(rating);
  const token = challengeToken(link);

  return (
    <Page
      refreshing={refreshing}
      onRefresh={async () => {
        setRefreshing(true);
        await load();
        setRefreshing(false);
      }}
    >
      <TopBar
        large
        title="Battle"
        actions={
          <IconButton label="Leaderboard" onPress={() => router.push('/leaderboard')}>
            <Trophy size={20} strokeWidth={1.75} color={c.fg2} />
          </IconButton>
        }
      />
      <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 16, padding: 20 }}>
        <Avatar name={me?.username ?? 'You'} size={48} />
        <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
          <T size={14} tone="fg2" numberOfLines={1}>
            {`${me?.username ?? 'You'}${me?.is_guest ? ' · guest' : ''}`}
          </T>
          <RankBadge rating={rating} size="md" />
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <T size={28} lh={32} mono tracking={-0.8}>
            {rating.toLocaleString('en-IN')}
          </T>
          <T size={12} tone="fg3">
            {next ? `${next.minRating - rating} to ${next.name}` : 'Top rank'}
          </T>
        </View>
      </Card>
      <View style={{ gap: 8 }}>
        <Button size="lg" fullWidth icon={<Swords size={20} strokeWidth={1.75} color={c.onAction} />} onPress={() => router.push('/battle/new')}>
          New battle
        </Button>
        <Button variant="ghost" fullWidth icon={<Link2 size={18} strokeWidth={1.75} color={c.fg2} />} onPress={() => setJoining(true)}>
          I have a challenge link
        </Button>
      </View>
      {!loading && !sessionUser && (
        <T size={13} tone="fg3" align="center">
          No account needed. You’ll play as a guest.
        </T>
      )}
      <H2>Recent battles</H2>
      {battles === null ? (
        <Card style={{ gap: 16 }}>
          <Skeleton height={36} radius={10} />
          <Skeleton height={36} radius={10} />
        </Card>
      ) : battles.length === 0 ? (
        <Card>
          <EmptyState compact icon={<Swords size={24} strokeWidth={1.75} color={c.fg3} />} title="No battles yet" body="Your battles and challenges will show up here." />
        </Card>
      ) : (
        <Card flush>
          {battles.map((item, i) => (
            <LogRow key={item.battle_id} item={item} divider={i < battles.length - 1} />
          ))}
        </Card>
      )}
      <Sheet
        open={joining}
        onClose={() => setJoining(false)}
        title="Open a challenge"
        footer={
          <Button
            size="lg"
            fullWidth
            disabled={!token}
            onPress={() => {
              setJoining(false);
              setLink('');
              router.push(`/c/${token}` as Href);
            }}
          >
            Open challenge
          </Button>
        }
      >
        <TextField label="Challenge link" placeholder="Paste the link your friend sent" autoCapitalize="none" autoCorrect={false} value={link} onChangeText={setLink} />
      </Sheet>
    </Page>
  );
}
