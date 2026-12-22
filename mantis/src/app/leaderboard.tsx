import { router } from 'expo-router';
import { Trophy } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { RankBadge } from '@/components/RankBadge';
import { Tabs } from '@/components/ui/controls';
import { Page, TopBar } from '@/components/ui/Page';
import { Avatar, Card, EmptyState, ListRow, ProgressBar, Skeleton } from '@/components/ui/surfaces';
import { T } from '@/components/ui/Text';
import { useSession } from '@/features/auth/session';
import { battleApi, type Leaderboard, type LeaderRow } from '@/features/battle/api';
import { getNextRank, getRank, getRankByKey, RANK_TIERS, rankProgress } from '@/lib/config/ranks';
import { useTheme } from '@/lib/theme';

type Period = 'week' | 'all';

function Row({ row, period, divider }: { row: LeaderRow; period: Period; divider?: boolean }) {
  const { c } = useTheme();
  const v = row.value;
  return (
    <ListRow
      divider={divider}
      highlight={row.me}
      leading={
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <T size={13} mono tone="fg3" style={{ width: 28, textAlign: 'right' }}>
            {row.position}
          </T>
          <Avatar name={row.username} size={36} />
        </View>
      }
      title={row.me ? `${row.username} (you)` : row.username}
      trailing={
        <View style={{ alignItems: 'flex-end', gap: 2 }}>
          <T size={15} mono color={period === 'week' ? (v > 0 ? c.onCorrect : v < 0 ? c.onIncorrect : c.fg3) : c.fg}>
            {period === 'week' ? (v > 0 ? `+${v}` : v < 0 ? `−${Math.abs(v)}` : '±0') : v.toLocaleString('en-IN')}
          </T>
          <RankBadge tier={getRankByKey(row.rank_key) ?? getRank(row.rating)} />
        </View>
      }
    />
  );
}

export default function LeaderboardScreen() {
  const { c } = useTheme();
  const { user } = useSession();
  const [period, setPeriod] = useState<Period>('week');
  const [data, setData] = useState<Record<Period, Leaderboard | null>>({ week: null, all: null });

  useEffect(() => {
    if (data[period]) return;
    battleApi
      .leaderboard(period)
      .then((d) => setData((cur) => ({ ...cur, [period]: d })))
      .catch(() => setData((cur) => ({ ...cur, [period]: { period, rows: [], me: null } })));
  }, [period, data]);

  const board = data[period];
  const me = board?.me ?? data.all?.me ?? null;
  const myRating = me?.rating ?? null;
  const next = myRating != null ? getNextRank(myRating) : null;
  const inTop = board?.rows.some((r) => r.me);

  return (
    <Page focus>
      <TopBar onBack={() => (router.canGoBack() ? router.back() : router.replace('/battle'))} title="Leaderboard" />
      <Tabs
        value={period}
        onChange={setPeriod}
        items={[
          { value: 'week', label: 'This week' },
          { value: 'all', label: 'All-time' },
        ]}
      />
      {user && myRating != null && (
        <Card style={{ gap: 12 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <RankBadge rating={myRating} size="md" />
            <T size={13} tone="fg3">
              {next ? `${next.minRating - myRating} to ${next.name}` : 'Top rank'}
            </T>
          </View>
          <ProgressBar progress={rankProgress(myRating)} />
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            {RANK_TIERS.map((t) => (
              <T key={t.key} size={11} weight={t.key === getRank(myRating).key ? 600 : 400} tone={t.key === getRank(myRating).key ? 'fg' : 'fg3'}>
                {t.name === 'Senior Resident' ? 'Sr Resident' : t.name}
              </T>
            ))}
          </View>
        </Card>
      )}
      {!board ? (
        <Card style={{ gap: 16 }}>
          {[0, 1, 2, 3, 4].map((i) => (
            <Skeleton key={i} height={36} radius={10} />
          ))}
        </Card>
      ) : board.rows.length === 0 ? (
        <Card>
          <EmptyState
            compact
            icon={<Trophy size={24} strokeWidth={1.75} color={c.fg3} />}
            title={period === 'week' ? 'No ranked games this week' : 'No players yet'}
            body={period === 'week' ? 'Play a ranked battle to get on this week’s board.' : undefined}
          />
        </Card>
      ) : (
        <Card flush>
          {board.rows.map((r, i) => (
            <Row key={`${r.position}-${r.username}`} row={r} period={period} divider={i < board.rows.length - 1 || (!inTop && !!board.me)} />
          ))}
          {!inTop && board.me && (
            <>
              <T size={13} tone="fg4" align="center" style={{ paddingVertical: 6, borderBottomWidth: 1, borderColor: c.line }}>
                ···
              </T>
              <Row row={board.me} period={period} />
            </>
          )}
        </Card>
      )}
      <T size={13} tone="fg3" align="center">
        {period === 'week' ? 'Rating gained in ranked play over the last 7 days. ' : ''}Only usernames are shown.
      </T>
    </Page>
  );
}
