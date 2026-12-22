import { router, useFocusEffect } from 'expo-router';
import { ArrowRight, Flame, Layers, NotebookPen, Swords, Trophy } from 'lucide-react-native';
import { useCallback, useState } from 'react';
import { Pressable, View } from 'react-native';
import { GoalCard } from '@/components/flashcards/GoalCard';
import { useChrome } from '@/components/layout/chrome';
import { Landing } from '@/components/onboarding';
import { RankBadge } from '@/components/RankBadge';
import { Button } from '@/components/ui/controls';
import { Logo, Page } from '@/components/ui/Page';
import { Avatar, Card, ListRow, ProgressRing, Skeleton } from '@/components/ui/surfaces';
import { T } from '@/components/ui/Text';
import { ensurePlayer } from '@/features/auth/guest';
import { useSession } from '@/features/auth/session';
import { battleApi, type BattleProfile, type MyStats } from '@/features/battle/api';
import { useFlashcards } from '@/features/flashcards/store';
import { STARTING_RATING } from '@/lib/config/ranks';
import { ANTENNA, useTheme } from '@/lib/theme';

const DEFAULT_GOAL = 50;

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

export default function HomeScreen() {
  const { sessionUser, loading } = useSession();
  if (loading) {
    return (
      <Page>
        <Skeleton height={176} radius={16} />
      </Page>
    );
  }
  return sessionUser ? <SignedInHome key={sessionUser.id} /> : <Landing />;
}

function Streak({ days }: { days: number }) {
  return (
    <View accessibilityLabel={`${days}-day streak`} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
      <Flame size={16} strokeWidth={1.75} color={ANTENNA} fill={ANTENNA} />
      <T size={14} mono tone="onHighlight">
        {days}
      </T>
    </View>
  );
}

function SignedInHome() {
  const { c } = useTheme();
  const { sidebar } = useChrome();
  const { user, isGuest } = useSession();
  const { totals, rows, reload, ready, stats, cfg } = useFlashcards();
  const [profile, setProfile] = useState<BattleProfile | null>(null);
  const [quiz, setQuiz] = useState<MyStats | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(
    () => Promise.all([reload(), ensurePlayer().then(setProfile).catch(() => {}), battleApi.myStats().then(setQuiz).catch(() => {})]),
    [reload],
  );
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const meta = (user?.user_metadata ?? {}) as { daily_goal?: number; full_name?: string };
  const goal = Number(meta.daily_goal) || DEFAULT_GOAL;
  const done = quiz?.answered_today ?? 0;
  const left = Math.max(0, goal - done);
  // Without a daily limit every unseen card is available: that isn't "due".
  const due = (cfg.limits ? totals.new : 0) + totals.learn + totals.review;
  // Any study counts: whichever streak is longer.
  const streak = Math.max(stats?.streak ?? 0, quiz?.day_streak ?? 0);
  const rating = profile?.rating ?? STARTING_RATING;
  const name = profile?.username ?? meta.full_name?.split(' ')[0] ?? '';
  const mistakes = rows.find((d) => d.kind === 'mistakes' && d.is_mine)?.card_count ?? 0;

  return (
    <Page
      refreshing={refreshing}
      onRefresh={async () => {
        setRefreshing(true);
        await load();
        setRefreshing(false);
      }}
    >
      {!sidebar && (
        <View style={{ height: 40, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: -4 }}>
          <Logo size={20} />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            {streak > 0 && <Streak days={streak} />}
            <Pressable accessibilityLabel="Profile" accessibilityRole="button" onPress={() => router.navigate('/account')}>
              <Avatar name={name || 'You'} size={32} />
            </Pressable>
          </View>
        </View>
      )}
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' }}>
        <View style={{ flex: 1 }}>
          <T size={14} tone="fg3">
            {greeting()}
          </T>
          {name ? (
            <T size={26} lh={32} weight={600} tracking={-0.5} numberOfLines={1}>
              {name}
            </T>
          ) : (
            <Skeleton width={160} height={28} />
          )}
        </View>
        {sidebar && streak > 0 && <Streak days={streak} />}
      </View>

      <GoalCard />

      <Card style={{ gap: 18, padding: 20 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 18 }}>
          <ProgressRing progress={(done / goal) * 100}>
            <T size={19} lh={22} mono>
              {done}
            </T>
          </ProgressRing>
          <View style={{ flex: 1 }}>
            <T size={13} tone="fg3">{`Question goal · ${goal}`}</T>
            <T size={17} lh={24} weight={600}>
              {left > 0 ? `${left} questions to go` : 'Goal done for today'}
            </T>
            <T size={13} tone="fg3" style={{ marginTop: 2 }}>
              Answered in battles today
            </T>
          </View>
        </View>
        <Button size="lg" variant="secondary" fullWidth icon={<ArrowRight size={20} strokeWidth={1.75} color={c.fg} />} onPress={() => router.push('/battle/new')}>
          Start a battle
        </Button>
      </Card>

      <View style={{ flexDirection: 'row', gap: 12 }}>
        <Card onPress={() => router.navigate('/flashcards')} style={{ flex: 1, gap: 10 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Layers size={16} strokeWidth={1.75} color={c.fg3} />
            <T size={13} weight={500} tone="fg3" numberOfLines={1}>
              Due flashcards
            </T>
          </View>
          <T size={28} lh={32} mono tracking={-0.8}>
            {ready ? due : '–'}
          </T>
          <T size={13} weight={500} tone="link">
            {!ready || due > 0 ? 'Review now' : totals.new ? 'Learn new cards' : 'All caught up'}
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
        <ListRow
          icon={<Swords size={18} strokeWidth={1.75} color={c.fg2} />}
          title="Quick battle"
          subtitle="Blitz · Ranked · All subjects"
          chevron
          divider
          onPress={() => router.push('/battle/new?again=1&mode=blitz&cat=all&rated=1')}
        />
        <ListRow
          icon={<NotebookPen size={18} strokeWidth={1.75} color={c.fg2} />}
          title="Mistake notebook"
          subtitle={mistakes ? `${mistakes} ${mistakes === 1 ? 'question' : 'questions'} to revisit` : 'Questions you get wrong land here'}
          chevron
          onPress={() => router.navigate(`/flashcards?tab=mistakes&at=${Date.now()}`)}
        />
      </Card>

      {isGuest && (
        <Card sunken style={{ gap: 12 }}>
          <T size={15} weight={600}>
            You’re using a guest account
          </T>
          <T size={14} tone="fg2">
            Your progress is only on this device. Sign up to keep it and use it on your other devices.
          </T>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button onPress={() => router.push('/signup')}>Sign up</Button>
            <Button variant="secondary" onPress={() => router.push('/login')}>
              Log in
            </Button>
          </View>
        </Card>
      )}

      {quiz && quiz.answered_total > 0 && (
        <T size={13} tone="fg3" align="center">
          {`${quiz.answered_total.toLocaleString('en-IN')} answered · ${Math.round((quiz.correct_total / quiz.answered_total) * 100)}% accuracy`}
        </T>
      )}
    </Page>
  );
}
