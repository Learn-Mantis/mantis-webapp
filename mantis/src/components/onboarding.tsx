import { useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { BotAvatar, PlayerScore } from '@/components/battle/shared';
import { RankBadge } from '@/components/RankBadge';
import { Button } from '@/components/ui/controls';
import { Logo, Page, TopBar } from '@/components/ui/Page';
import { Explanation, MCQOption, ResultIcon, type OptionState } from '@/components/ui/Quiz';
import { Sheet } from '@/components/ui/Sheet';
import { Avatar, Card, Countdown, ListRow, SegmentBar, type Segment } from '@/components/ui/surfaces';
import { T } from '@/components/ui/Text';
import { useToast } from '@/components/ui/toast';
import { ensurePlayer } from '@/features/auth/guest';
import { DEMO_QUESTIONS, type ClinicalVignette } from '@/features/onboarding/demo-questions';

type Opt = 'A' | 'B' | 'C' | 'D';
const OPTS: Opt[] = ['A', 'B', 'C', 'D'];
const SECONDS = 20;
const REVEAL_MS = 1600;

interface Round {
  mine: Opt | null;
  mineCorrect: boolean;
  botCorrect: boolean;
}

/** Intern-level bot: right a bit over half the time, answers in 4–11 s. */
function botPlan(q: ClinicalVignette) {
  const correct = Math.random() < 0.55;
  const wrong = OPTS.filter((o) => o !== q.correctOption);
  return { at: 4000 + Math.random() * 7000, pick: correct ? q.correctOption : wrong[Math.floor(Math.random() * wrong.length)] };
}

/** Signed-out landing page: a 5-question demo against a practice bot. */
export function Landing() {
  const router = useRouter();
  const toast = useToast();
  const [stage, setStage] = useState<'intro' | 'play' | 'result'>('intro');
  const [rounds, setRounds] = useState<Round[]>([]);
  const [starting, setStarting] = useState(false);

  if (stage === 'play') {
    return (
      <DemoMatch
        onExit={() => setStage('intro')}
        onFinish={(r) => {
          setRounds(r);
          setStage('result');
        }}
      />
    );
  }
  if (stage === 'result') return <DemoResult rounds={rounds} onReplay={() => setStage('play')} />;

  async function guest() {
    setStarting(true);
    try {
      await ensurePlayer();
      router.replace('/');
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not start. Please try again.', 'error');
    } finally {
      setStarting(false);
    }
  }

  return (
    <Page focus narrow>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Logo size={22} />
        <Button variant="ghost" size="sm" onPress={() => router.push('/login')}>
          Log in
        </Button>
      </View>
      <View style={{ gap: 10, paddingTop: 48 }}>
        <T size={34} lh={40} weight={600} tracking={-0.8}>
          {'NEET\u2011PG and INI\u2011CET practice, one question at a time.'}
        </T>
        <T size={15} tone="fg3">
          Try five questions against a practice bot. No account needed.
        </T>
      </View>
      <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginVertical: 8 }}>
        <Avatar name="you" size={40} />
        <View style={{ flex: 1 }}>
          <T weight={600}>You</T>
          <T size={13} tone="fg3">
            Guest
          </T>
        </View>
        <T size={13} weight={600} tone="fg4">
          vs
        </T>
        <View style={{ flex: 1, alignItems: 'flex-end' }}>
          <T weight={600}>Intern bot</T>
          <RankBadge rating={1000} />
        </View>
        <BotAvatar size={40} />
      </Card>
      <View style={{ gap: 10 }}>
        <Button size="lg" fullWidth onPress={() => setStage('play')}>
          Start demo
        </Button>
        <Button size="lg" variant="secondary" fullWidth loading={starting} onPress={guest}>
          Continue as guest
        </Button>
        <T size={14} tone="fg3" align="center" style={{ marginTop: 4 }}>
          Skip —{' '}
          <T size={14} weight={600} tone="link" onPress={() => router.push('/signup')}>
            Sign up
          </T>{' '}
          or{' '}
          <T size={14} weight={600} tone="link" onPress={() => router.push('/login')}>
            log in
          </T>
        </T>
      </View>
    </Page>
  );
}

function DemoMatch({ onFinish, onExit }: { onFinish: (r: Round[]) => void; onExit: () => void }) {
  const [qi, setQi] = useState(0);
  const [selected, setSelected] = useState<Opt | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [botDone, setBotDone] = useState(false);
  const [left, setLeft] = useState(SECONDS);
  const [rounds, setRounds] = useState<Round[]>([]);
  const [plan, setPlan] = useState(() => botPlan(DEMO_QUESTIONS[0]));
  const nextTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const q = DEMO_QUESTIONS[qi];

  const reveal = useCallback(
    (choice: Opt | null) => {
      if (revealed) return;
      setSelected(choice);
      setRevealed(true);
      setBotDone(true);
      const next = [...rounds, { mine: choice, mineCorrect: choice === q.correctOption, botCorrect: plan.pick === q.correctOption }];
      setRounds(next);
      nextTimer.current = setTimeout(() => {
        if (qi + 1 >= DEMO_QUESTIONS.length) return onFinish(next);
        setPlan(botPlan(DEMO_QUESTIONS[qi + 1]));
        setQi(qi + 1);
        setSelected(null);
        setRevealed(false);
        setBotDone(false);
        setLeft(SECONDS);
      }, REVEAL_MS);
    },
    [revealed, q, rounds, qi, plan, onFinish],
  );
  useEffect(
    () => () => {
      if (nextTimer.current) clearTimeout(nextTimer.current);
    },
    [],
  );

  // Latest reveal for the clock below, without restarting the clock.
  const revealRef = useRef(reveal);
  useEffect(() => {
    revealRef.current = reveal;
  }, [reveal]);

  // Question clock + the bot's simulated answer time.
  useEffect(() => {
    if (revealed) return;
    const startedAt = Date.now();
    const id = setInterval(() => {
      const elapsed = Date.now() - startedAt;
      setLeft(Math.max(0, SECONDS - elapsed / 1000));
      if (elapsed >= plan.at) setBotDone(true);
      if (elapsed >= SECONDS * 1000) {
        clearInterval(id);
        revealRef.current(null);
      }
    }, 200);
    return () => clearInterval(id);
  }, [qi, revealed, plan]);

  const segments = (key: 'mineCorrect' | 'botCorrect'): Segment[] =>
    DEMO_QUESTIONS.map((_, i) => (i < rounds.length ? (rounds[i][key] ? 'correct' : 'incorrect') : i === qi ? 'current' : 'pending'));
  const stateFor = (o: Opt): OptionState => (revealed ? (o === q.correctOption ? 'correct' : o === selected ? 'incorrect' : 'dimmed') : 'idle');

  return (
    <Page focus>
      <TopBar backIcon="x" onBack={onExit} title="Demo" subtitle={`${qi + 1} of ${DEMO_QUESTIONS.length}`} />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: -8 }}>
        <PlayerScore name="You" score={rounds.filter((r) => r.mineCorrect).length} />
        <Countdown ring seconds={left} total={SECONDS} warnAt={5} />
        <PlayerScore name="Intern bot" bot score={rounds.filter((r) => r.botCorrect).length} done={botDone} right />
      </View>
      <View style={{ gap: 6 }}>
        <SegmentBar segments={segments('mineCorrect')} />
        <SegmentBar segments={segments('botCorrect')} />
      </View>
      <T size={13} tone="fg3">
        {q.subjectLabel}
      </T>
      <T size={17} lh={27}>
        {q.question}
      </T>
      <View style={{ gap: 8 }}>
        {OPTS.map((o) => (
          <MCQOption key={`${qi}-${o}`} letter={o} state={stateFor(o)} onPress={() => reveal(o)}>
            {q.options[o]}
          </MCQOption>
        ))}
      </View>
      <T size={14} tone="fg3" style={{ minHeight: 23 }}>
        {revealed && selected === null ? 'Time’s up' : ''}
      </T>
    </Page>
  );
}

function DemoResult({ rounds, onReplay }: { rounds: Round[]; onReplay: () => void }) {
  const router = useRouter();
  const [open, setOpen] = useState<number | null>(null);
  const a = rounds.filter((r) => r.mineCorrect).length;
  const b = rounds.filter((r) => r.botCorrect).length;
  const item = open !== null ? DEMO_QUESTIONS[open] : null;

  return (
    <Page
      focus
      narrow
      footer={
        <>
          <Button size="lg" fullWidth onPress={() => router.push('/signup')}>
            Create account
          </Button>
          <Button variant="ghost" fullWidth onPress={() => router.push('/login')}>
            I have an account
          </Button>
        </>
      }
    >
      <View style={{ alignItems: 'center', gap: 16, paddingTop: 24 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
          <Avatar name="you" size={44} />
          <T size={40} lh={46} mono tracking={-1}>{`${a} – ${b}`}</T>
          <BotAvatar size={44} />
        </View>
        <T size={26} lh={32} weight={600} tracking={-0.5} align="center">
          {a > b ? 'You beat the bot' : a < b ? 'The bot wins this one' : 'A draw'}
        </T>
        <T size={15} tone="fg3" align="center">
          Create an account to get a rating and play real opponents.
        </T>
      </View>
      <Card flush>
        {DEMO_QUESTIONS.map((q, i) => (
          <ListRow
            key={q.id}
            divider={i < DEMO_QUESTIONS.length - 1}
            title={`${i + 1}. ${q.subjectLabel}`}
            subtitle={q.question}
            onPress={() => setOpen(i)}
            trailing={<ResultIcon ok={rounds[i]?.mineCorrect} />}
          />
        ))}
      </Card>
      <Button variant="ghost" fullWidth onPress={onReplay}>
        Play the demo again
      </Button>
      <Sheet open={item !== null} onClose={() => setOpen(null)} title={open !== null ? `Question ${open + 1}` : ''}>
        {item && open !== null && (
          <>
            <T size={17} lh={27}>
              {item.question}
            </T>
            <View style={{ gap: 8 }}>
              {OPTS.map((o) => (
                <MCQOption
                  key={o}
                  letter={o}
                  state={o === item.correctOption ? 'correct' : o === rounds[open]?.mine ? 'incorrect' : 'dimmed'}
                  note={o === rounds[open]?.mine ? 'You' : undefined}
                >
                  {item.options[o]}
                </MCQOption>
              ))}
            </View>
            <Explanation answerLetter={item.correctOption} answerText={item.options[item.correctOption]}>
              {`${item.explanation}\n\n${item.clinicalPearl}`}
            </Explanation>
          </>
        )}
      </Sheet>
    </Page>
  );
}
