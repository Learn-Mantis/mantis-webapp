import { router, useFocusEffect } from 'expo-router';
import { ArrowRight, Flame, Layers, NotebookPen, Swords, Trophy } from 'lucide-react-native';
import { useCallback, useState } from 'react';
import { Pressable, View } from 'react-native';
import { RankBadge } from '@/components/RankBadge';
import { Button } from '@/components/ui/controls';
import { Logo, Page } from '@/components/ui/Page';
import { Avatar, Card, ListRow, ProgressRing, Skeleton } from '@/components/ui/surfaces';
import { T } from '@/components/ui/Text';
import { displayName, useSession } from '@/features/auth/session';
import { battleApi, type BattleProfile } from '@/features/battle/api';
import { stats as fetchStats, type Stats } from '@/features/flashcards/api';
import { useFlashcards } from '@/features/flashcards/store';
import { STARTING_RATING } from '@/lib/config/ranks';
import { ANTENNA, useTheme } from '@/lib/theme';

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

export default function HomeScreen() {
  const { c } = useTheme();
  const { user, isGuest, loading } = useSession();
  const { totals, rows, reload, ready } = useFlashcards();
  const [profile, setProfile] = useState<BattleProfile | null>(null);
  const [s, setS] = useState<Stats | null>(null);

  useFocusEffect(
    useCallback(() => {
      if (loading) return;
      reload();
      fetchStats().then(setS).catch(() => {});
      battleApi.ensureProfile().then(setProfile).catch(() => {});
    }, [loading, reload]),
  );

  const due = totals.new + totals.learn + totals.review;
  const doneToday = s?.today.reviews ?? 0;
  const goal = doneToday + due;
  const streak = s?.streak ?? 0;
  const rating = profile?.rating ?? STARTING_RATING;
  const meta = (user?.user_metadata ?? {}) as { full_name?: string };
  const name = user ? (profile?.username ?? meta.full_name?.split(' ')[0] ?? displayName(user)) : 'there';
  const mistakes = rows.find((d) => d.kind === 'mistakes' && d.is_mine)?.card_count ?? 0;

  return (
    <Page>
      <View style={{ height: 40, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: -4 }}>
        <Logo size={20} />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          {streak > 0 && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <Flame size={16} strokeWidth={1.75} color={ANTENNA} fill={ANTENNA} />
              <T size={14} mono tone="onHighlight">
                {streak}
              </T>
            </View>
          )}
          <Pressable accessibilityLabel="Profile" onPress={() => router.push('/account')}>
            <Avatar name={user ? name : 'You'} size={32} />
          </Pressable>
        </View>
      </View>

      <View>
        <T size={14} tone="fg3">
          {greeting()}
        </T>
        {loading ? (
          <Skeleton width={160} height={28} />
        ) : (
          <T size={26} lh={32} weight={600} tracking={-0.5}>
            {user ? name : 'Welcome to Mantis'}
          </T>
        )}
      </View>

      <Card style={{ gap: 18, padding: 20 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 18 }}>
          <ProgressRing progress={goal ? (doneToday / goal) * 100 : 100}>
            <T size={19} lh={22} mono>
              {doneToday}
            </T>
            <T size={11} mono tone="fg3">
              /{goal}
            </T>
          </ProgressRing>
          <View style={{ flex: 1 }}>
            <T size={13} tone="fg3">
              Today’s flashcards
            </T>
            <T size={17} lh={24} weight={600}>
              {!ready ? 'Loading…' : due > 0 ? `${due} ${due === 1 ? 'card' : 'cards'} to go` : 'All caught up today'}
            </T>
            <T size={13} tone="fg3" style={{ marginTop: 2 }}>
              {s ? `+${s.today.xp} XP today` : ' '}
            </T>
          </View>
        </View>
        <Button size="lg" fullWidth disabled={!due} onPress={() => router.push('/study/all')} icon={undefined}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <T size={16} weight={600} color={due ? c.onAction : c.fg4}>
              {due ? 'Study now' : 'Nothing due'}
            </T>
            {due > 0 && <ArrowRight size={20} strokeWidth={1.75} color={c.onAction} />}
          </View>
        </Button>
      </Card>

      <View style={{ flexDirection: 'row', gap: 12 }}>
        <Card onPress={() => router.push('/flashcards')} style={{ flex: 1, gap: 10 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Layers size={16} strokeWidth={1.75} color={c.fg3} />
            <T size={13} weight={500} tone="fg3">
              Due flashcards
            </T>
          </View>
          <T size={28} lh={32} mono tracking={-0.8}>
            {ready ? due : '–'}
          </T>
          <T size={13} weight={500} tone="link">
            {due > 0 ? 'Review now' : 'All caught up'}
          </T>
        </Card>
        <Card onPress={() => router.push('/leaderboard')} style={{ flex: 1, gap: 10 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Trophy size={16} strokeWidth={1.75} color={c.fg3} />
            <T size={13} weight={500} tone="fg3">
              Rating
            </T>
          </View>
          <T size={28} lh={32} mono tracking={-0.8}>
            {rating.toLocaleString('en-IN')}
          </T>
          <RankBadge rating={rating} />
        </Card>
      </View>

      <Card flush>
        <ListRow icon={<Swords size={18} strokeWidth={1.75} color={c.fg2} />} title="Battles" subtitle="1v1 quiz battles" chevron divider onPress={() => router.push('/battle')} />
        <ListRow
          icon={<NotebookPen size={18} strokeWidth={1.75} color={c.fg2} />}
          title="Mistake notebook"
          subtitle={mistakes ? `${mistakes} questions to revisit` : 'Questions you get wrong land here'}
          chevron
          onPress={() => router.push('/flashcards?tab=mistakes')}
        />
      </Card>

      {isGuest && (
        <Card sunken style={{ gap: 12 }}>
          <T size={15} weight={600}>
            You’re studying as a guest
          </T>
          <T size={14} tone="fg2">
            Your progress is saved on this device’s guest account. Sign up to keep it and use it on the website too.
          </T>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button onPress={() => router.push('/signup')}>Sign up</Button>
            <Button variant="secondary" onPress={() => router.push('/login')}>
              Log in
            </Button>
          </View>
        </Card>
      )}

      {s && s.total_reviews > 0 && (
        <T size={13} tone="fg3" align="center">
          {`${s.total_reviews.toLocaleString('en-IN')} reviews · ${s.retention ?? '–'}% retention · ${s.total_xp.toLocaleString('en-IN')} XP`}
        </T>
      )}
    </Page>
  );
}
