import { useFocusEffect, useRouter } from 'expo-router';
import { Bot, Handshake, Hourglass, Link2, Search, Timer, Trophy, UserSearch, Zap, type LucideIcon } from 'lucide-react-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, BackHandler, View } from 'react-native';
import { Button, Chip } from '@/components/ui/controls';
import { ChoiceCard } from '@/components/ui/Field';
import { Page, TopBar } from '@/components/ui/Page';
import { Avatar, EmptyState, H2, mmss, SegmentBar } from '@/components/ui/surfaces';
import { T } from '@/components/ui/Text';
import { useToast } from '@/components/ui/toast';
import { ensurePlayer } from '@/features/auth/guest';
import { useSession } from '@/features/auth/session';
import { battleApi, BattleApiError, type BattleProfile, type Bot as BotRow } from '@/features/battle/api';
import { useMatchmaking } from '@/features/battle/use-matchmaking';
import { playPath, useStartBattle } from '@/features/battle/use-start-battle';
import { BATTLE_MODE_LIST, BATTLE_MODES, type BattleModeKey } from '@/lib/config/battle-modes';
import { RANK_TIERS, STARTING_RATING } from '@/lib/config/ranks';
import { categoryLabel, SUBJECTS, subjectsByGroup, type SubjectGroup } from '@/lib/config/subjects';
import { useTheme } from '@/lib/theme';

type Step = 'pool' | 'mode' | 'type' | 'how' | 'bot' | 'search';
const MAIN_STEPS: Step[] = ['pool', 'mode', 'type', 'how'];
const TITLES: Record<Step, string> = {
  pool: 'What do you want to play?',
  mode: 'Pick a mode',
  type: 'Ranked or friendly?',
  how: 'Who do you want to play?',
  bot: 'Choose a bot',
  search: '',
};
const MODE_ICON: Record<BattleModeKey, LucideIcon> = { blitz: Zap, rapid: Timer, marathon: Hourglass };
const GROUPS: { key: SubjectGroup; label: string }[] = [
  { key: 'pre-clinical', label: 'Pre-clinical' },
  { key: 'para-clinical', label: 'Para-clinical' },
  { key: 'clinical', label: 'Clinical' },
];

function groupDescription(group: SubjectGroup) {
  const names = subjectsByGroup(group).map((s) => s.name);
  return names.length > 4 ? `${names.slice(0, 3).join(', ')} + ${names.length - 3} more` : names.join(', ');
}

export interface SetupPreset {
  mode: BattleModeKey;
  categoryId: string;
  rated: boolean;
}

/** New battle: pool → mode → ranked/friendly → how (opponent / bot / challenge). */
export function SetupFlow({ preset }: { preset?: SetupPreset }) {
  const { c } = useTheme();
  const router = useRouter();
  const toast = useToast();
  const starter = useStartBattle();
  const { sessionUser, loading: authLoading } = useSession();
  const [step, setStep] = useState<Step>('pool');
  const [categoryId, setCategoryId] = useState<string | null>(preset?.categoryId ?? null);
  const [mode, setMode] = useState<BattleModeKey | null>(preset?.mode ?? null);
  const [rated, setRated] = useState<boolean | null>(preset?.rated ?? null);
  const [profile, setProfile] = useState<BattleProfile | null>(null);
  const [bots, setBots] = useState<BotRow[]>([]);
  const [botId, setBotId] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const rating = profile?.rating ?? STARTING_RATING;

  // replace: leaving the battle should return to the hub, not to "searching".
  const matchmaking = useMatchmaking(useCallback((id: string) => router.replace(playPath(id)), [router]));
  const { start: startSearch, cancel: cancelSearch } = matchmaking;

  useEffect(() => {
    battleApi.bots().then(setBots).catch(() => {});
  }, []);
  useEffect(() => {
    if (authLoading || !sessionUser) return;
    ensurePlayer().then(setProfile).catch(() => {});
  }, [authLoading, sessionUser?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Closing the screen any other way (sidebar, browser back) leaves the queue.
  const searching = useRef(false);
  useEffect(() => {
    searching.current = matchmaking.searching;
  }, [matchmaking.searching]);
  useEffect(
    () => () => {
      if (searching.current) battleApi.matchCancel().catch(() => {});
    },
    [],
  );

  const nearestBot = bots.length ? [...bots].sort((a, b) => Math.abs(a.rating - rating) - Math.abs(b.rating - rating))[0] : null;

  useEffect(() => {
    if (step !== 'search') return;
    const started = Date.now();
    const id = setInterval(() => setElapsed(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => clearInterval(id);
  }, [step]);

  const findOpponent = useCallback(
    async (m: BattleModeKey, cat: string, r: boolean) => {
      try {
        setProfile(await ensurePlayer());
        setElapsed(0);
        setStep('search');
        startSearch({ mode: m, categoryId: cat, rated: r });
      } catch (e) {
        toast(e instanceof BattleApiError ? e.message : 'Could not start matchmaking.', 'error');
      }
    },
    [startSearch, toast],
  );

  // "Play again" after a live battle: same settings, straight to searching.
  const autoStarted = useRef(false);
  useEffect(() => {
    if (autoStarted.current || !preset || authLoading) return;
    const t = setTimeout(() => {
      autoStarted.current = true;
      findOpponent(preset.mode, preset.categoryId, preset.rated);
    }, 0);
    return () => clearTimeout(t);
  }, [preset, authLoading, findOpponent]);

  const back = useCallback(() => {
    if (step === 'search') {
      cancelSearch().then((matched) => (matched ? router.replace(playPath(matched)) : setStep('how')));
      return;
    }
    if (step === 'bot') return setStep('how');
    const i = MAIN_STEPS.indexOf(step);
    if (i <= 0) router.replace('/battle');
    else setStep(MAIN_STEPS[i - 1]);
  }, [step, cancelSearch, router]);

  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        back();
        return true;
      });
      return () => sub.remove();
    }, [back]),
  );

  async function fallback(to: 'bot' | 'challenge') {
    const s = matchmaking.settings;
    const matched = await cancelSearch();
    if (matched) return router.replace(playPath(matched));
    if (!s) return;
    const id = to === 'bot' ? nearestBot && (await starter.startBot(nearestBot.id, s.mode, s.categoryId)) : await starter.startChallenge(s.mode, s.categoryId, s.rated);
    if (!id) setStep('how');
  }

  const stepIndex = MAIN_STEPS.indexOf(step === 'bot' ? 'how' : step);
  const summary = [categoryId && categoryLabel(categoryId), mode && BATTLE_MODES[mode].label, rated != null && (rated ? 'Ranked' : 'Friendly')]
    .filter(Boolean)
    .slice(0, step === 'bot' ? 3 : stepIndex)
    .join(' · ');
  const icon = (I: LucideIcon) => <I size={20} strokeWidth={1.75} color={c.fg2} />;

  if (step === 'search') {
    return (
      <Page focus>
        <TopBar backIcon="x" onBack={back} />
        {!matchmaking.showFallback ? (
          <View style={{ alignItems: 'center', gap: 20, paddingTop: 80 }}>
            <View style={{ width: 120, height: 120, alignItems: 'center', justifyContent: 'center' }}>
              <Avatar name={profile?.username ?? 'You'} size={84} />
            </View>
            <ActivityIndicator color={c.accent} />
            <View style={{ alignItems: 'center', gap: 4 }}>
              <T size={21} lh={28} weight={600}>
                Finding an opponent
              </T>
              <T size={14} mono tone="fg3">
                {`${mmss(elapsed)} · ${Math.max(750, rating - matchmaking.range).toLocaleString('en-IN')}–${(rating + matchmaking.range).toLocaleString('en-IN')}`}
              </T>
              {matchmaking.error && (
                <T size={13} tone="onIncorrect" align="center">
                  {matchmaking.error}
                </T>
              )}
            </View>
            <Button variant="ghost" onPress={back} style={{ alignSelf: 'center' }}>
              Cancel
            </Button>
          </View>
        ) : (
          <View style={{ gap: 10 }}>
            <EmptyState compact icon={<UserSearch size={24} strokeWidth={1.75} color={c.fg3} />} title="No one at your level right now" body="Play a bot instead, or send a link and battle later." />
            {nearestBot && (
              <ChoiceCard
                icon={icon(Bot)}
                chevron
                title={`Play ${nearestBot.name} bot`}
                subtitle="Practice · never rated"
                meta={nearestBot.rating.toLocaleString('en-IN')}
                onPress={() => fallback('bot')}
                disabled={starter.busy}
              />
            )}
            <ChoiceCard icon={icon(Link2)} chevron title="Send a challenge link" subtitle="Play now, your friend plays later" onPress={() => fallback('challenge')} disabled={starter.busy} />
            <T size={13} tone="fg3" align="center" style={{ paddingTop: 8 }}>
              {`Still searching · ${mmss(elapsed)}`}
            </T>
          </View>
        )}
      </Page>
    );
  }

  return (
    <Page
      focus
      footer={
        step === 'bot' ? (
          <Button size="lg" fullWidth loading={starter.busy} disabled={!botId} onPress={() => botId && mode && categoryId && starter.startBot(botId, mode, categoryId)}>
            {`Play ${bots.find((b) => b.id === botId)?.name ?? 'bot'}`}
          </Button>
        ) : undefined
      }
    >
      <TopBar title="New battle" onBack={back} />
      <SegmentBar segments={MAIN_STEPS.map((_, i) => (i < stepIndex ? 'correct' : i === stepIndex ? 'current' : 'pending'))} />
      <View style={{ gap: 4 }}>
        <T size={26} lh={32} weight={600} tracking={-0.5}>
          {TITLES[step]}
        </T>
        {summary ? (
          <T size={15} tone="fg3">
            {summary}
          </T>
        ) : null}
      </View>

      {step === 'pool' && (
        <>
          <View style={{ gap: 10 }}>
            {[...GROUPS.map((g) => ({ id: g.key as string, label: g.label, sub: groupDescription(g.key) })), { id: 'all', label: 'All subjects', sub: 'Mixed from the full syllabus' }].map((g) => (
              <ChoiceCard
                key={g.id}
                chevron
                title={g.label}
                subtitle={g.sub}
                onPress={() => {
                  setCategoryId(g.id);
                  setStep('mode');
                }}
              />
            ))}
          </View>
          <H2>Or one subject</H2>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {SUBJECTS.map((s) => (
              <Chip
                key={s.code}
                onPress={() => {
                  setCategoryId(s.code);
                  setStep('mode');
                }}
              >
                {s.name}
              </Chip>
            ))}
          </View>
        </>
      )}

      <View style={{ gap: 10 }}>
        {step === 'mode' &&
          BATTLE_MODE_LIST.map((m) => (
            <ChoiceCard
              key={m.key}
              icon={icon(MODE_ICON[m.key])}
              chevron
              title={m.label}
              subtitle={m.tagline}
              onPress={() => {
                setMode(m.key);
                setStep('type');
              }}
            />
          ))}

        {step === 'type' &&
          (
            [
              [true, Trophy, 'Ranked', 'Win or lose rating'],
              [false, Handshake, 'Friendly', 'No rating change'],
            ] as const
          ).map(([r, I, t, sub]) => (
            <ChoiceCard
              key={t}
              icon={icon(I)}
              chevron
              title={t}
              subtitle={sub}
              onPress={() => {
                setRated(r);
                setStep('how');
              }}
            />
          ))}

        {step === 'how' && mode && categoryId && rated !== null && (
          <>
            <ChoiceCard icon={icon(Search)} chevron title="Find an opponent" subtitle="Live, against a player near your rating" onPress={() => findOpponent(mode, categoryId, rated)} />
            <ChoiceCard
              icon={icon(Bot)}
              chevron
              title="Practice vs bot"
              subtitle="Choose a level · bots never change rating"
              onPress={() => {
                setBotId((cur) => cur ?? nearestBot?.id ?? null);
                setStep('bot');
              }}
            />
            <ChoiceCard
              icon={icon(Link2)}
              chevron
              title="Challenge link"
              subtitle="You play first, then a friend plays the same questions"
              onPress={() => starter.startChallenge(mode, categoryId, rated)}
              disabled={starter.busy}
            />
          </>
        )}

        {step === 'bot' &&
          bots.map((b) => (
            <ChoiceCard
              key={b.id}
              icon={icon(Bot)}
              title={`${b.name} · ${RANK_TIERS.find((r) => r.key === b.rank_key)?.name ?? ''}`}
              subtitle={b.id === nearestBot?.id ? 'Closest to your rating' : b.blurb}
              meta={b.rating.toLocaleString('en-IN')}
              selected={botId === b.id}
              onPress={() => setBotId(b.id)}
            />
          ))}
      </View>
    </Page>
  );
}
