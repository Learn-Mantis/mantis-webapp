import { useLocalSearchParams, useRouter } from 'expo-router';
import { Link2Off } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { RankBadge } from '@/components/RankBadge';
import { Button } from '@/components/ui/controls';
import { Logo, Page } from '@/components/ui/Page';
import { Sheet } from '@/components/ui/Sheet';
import { Avatar, Card, EmptyState } from '@/components/ui/surfaces';
import { T } from '@/components/ui/Text';
import { useToast } from '@/components/ui/toast';
import { ensurePlayer } from '@/features/auth/guest';
import { useSession } from '@/features/auth/session';
import { battleApi, BattleApiError, type ChallengePeek } from '@/features/battle/api';
import { playPath } from '@/features/battle/use-start-battle';
import { BATTLE_MODES } from '@/lib/config/battle-modes';
import { categoryLabel } from '@/lib/config/subjects';
import { useTheme } from '@/lib/theme';

const DEAD_ENDS: Record<string, { title: string; body: string }> = {
  not_found: { title: 'Link not found', body: 'Check that you copied the whole link.' },
  used: { title: 'This link has been used', body: 'Each challenge link can be played once. Ask your friend for a new one.' },
  expired: { title: 'This challenge has expired', body: 'Challenge links last 24 hours.' },
  own_challenge: { title: 'This is your own link', body: 'Send it to a friend. It can be played once.' },
  offline: { title: 'Couldn’t load the challenge', body: 'Check your connection and open the link again.' },
};

/** Landing page for a shared challenge link. Works signed out. */
export default function ChallengeLinkScreen() {
  const { token } = useLocalSearchParams<{ token: string }>();
  const { c } = useTheme();
  const router = useRouter();
  const toast = useToast();
  const { loading, sessionUser } = useSession();
  const [peek, setPeek] = useState<ChallengePeek | { status: 'offline' } | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [starting, setStarting] = useState(false);

  // Peek again once we know who's looking (resume / own-link detection).
  useEffect(() => {
    if (loading) return;
    battleApi
      .peekChallenge(token)
      .then(setPeek)
      .catch((e) => setPeek({ status: e instanceof BattleApiError && e.code === 'not_found' ? 'not_found' : 'offline' }));
  }, [token, loading, sessionUser?.id]);

  async function start() {
    setStarting(true);
    try {
      await ensurePlayer();
      const id = await battleApi.claimChallenge(token);
      setConfirming(false);
      router.replace(playPath(id));
    } catch (e) {
      toast(e instanceof BattleApiError ? e.message : 'Could not start the challenge.', 'error');
      setConfirming(false);
      battleApi.peekChallenge(token).then(setPeek).catch(() => {});
    } finally {
      setStarting(false);
    }
  }

  const deadEnd = peek && DEAD_ENDS[peek.status];
  const open = peek?.status === 'open' ? (peek as ChallengePeek) : null;
  const mode = open?.mode ? BATTLE_MODES[open.mode] : null;

  return (
    <Page
      focus
      narrow
      footer={
        open ? (
          <>
            <Button size="lg" fullWidth onPress={() => setConfirming(true)}>
              Play challenge
            </Button>
            {!sessionUser && (
              <T size={13} tone="fg3" align="center">
                No account needed.{' '}
                <T size={13} weight={600} tone="link" onPress={() => router.push(`/login?next=/c/${token}`)}>
                  Log in
                </T>{' '}
                to play with your rating.
              </T>
            )}
          </>
        ) : undefined
      }
    >
      <Logo size={20} />
      {!peek && (
        <T size={14} tone="fg3" align="center" style={{ marginTop: 96 }}>
          Loading challenge…
        </T>
      )}
      {deadEnd && (
        <EmptyState
          icon={<Link2Off size={24} strokeWidth={1.75} color={c.fg3} />}
          title={deadEnd.title}
          body={deadEnd.body}
          action={<Button onPress={() => router.replace('/battle/new')}>Start your own battle</Button>}
        />
      )}
      {peek?.status === 'yours' && (peek as ChallengePeek).battle_id && (
        <View style={{ gap: 16, paddingTop: 80 }}>
          <T size={21} lh={28} weight={600} align="center">
            You’ve started this challenge
          </T>
          <T size={15} tone="fg3" align="center">
            Pick up where you left off. The clock kept running.
          </T>
          <Button size="lg" fullWidth onPress={() => router.replace(playPath((peek as ChallengePeek).battle_id!))}>
            Continue
          </Button>
        </View>
      )}
      {open && mode && open.host && (
        <View style={{ alignItems: 'center', gap: 20, paddingTop: 60 }}>
          <Avatar name={open.host.username} size={80} />
          <View style={{ alignItems: 'center', gap: 6 }}>
            <T size={21} lh={28} weight={600} align="center">{`${open.host.username} challenged you`}</T>
            <RankBadge rating={open.host.rating} showRating />
          </View>
          <Card sunken style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 20 }}>
            {(
              [
                [categoryLabel(open.category_id ?? 'all'), 'Subjects'],
                [mode.label, 'Mode'],
                [open.question_count ? String(open.question_count) : '5 min', open.question_count ? 'Questions' : 'Time'],
                [open.rated ? 'Ranked' : 'Friendly', 'Type'],
              ] as const
            ).map(([v, l]) => (
              <View key={l} style={{ alignItems: 'center' }}>
                <T size={15} weight={600}>
                  {v}
                </T>
                <T size={12} tone="fg3">
                  {l}
                </T>
              </View>
            ))}
          </Card>
          <T size={14} tone="fg3" align="center">
            Their score stays hidden until you finish.
          </T>
        </View>
      )}
      <Sheet
        open={confirming}
        onClose={() => !starting && setConfirming(false)}
        title="This link can only be played once"
        footer={
          <>
            <Button size="lg" fullWidth loading={starting} onPress={start}>
              Start now
            </Button>
            <Button variant="ghost" fullWidth disabled={starting} onPress={() => setConfirming(false)}>
              Not now
            </Button>
          </>
        }
      >
        <T size={15} tone="fg2">
          Once you start, leaving counts as finished. Start now?
        </T>
      </Sheet>
    </Page>
  );
}
