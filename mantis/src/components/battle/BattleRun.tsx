import { Flag } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { BackHandler, Platform, View } from 'react-native';
import { BattleResults } from '@/components/battle/BattleResults';
import { battleTag, PlayerScore } from '@/components/battle/shared';
import { Button } from '@/components/ui/controls';
import { Page, TopBar } from '@/components/ui/Page';
import { MCQOption, type OptionState } from '@/components/ui/Quiz';
import { Sheet } from '@/components/ui/Sheet';
import { Countdown, EmptyState, SegmentBar, Skeleton, type Segment } from '@/components/ui/surfaces';
import { T } from '@/components/ui/Text';
import type { BattleState, Option } from '@/features/battle/api';
import { useBattleRun } from '@/features/battle/use-battle-run';
import { BATTLE_MODES } from '@/lib/config/battle-modes';
import { categoryLabel, subjectName } from '@/lib/config/subjects';
import { useTheme } from '@/lib/theme';

const OPTIONS: Option[] = ['A', 'B', 'C', 'D'];

export function BattleRun({ battleId, onExit, onPlayAgain }: { battleId: string; onExit: () => void; onPlayAgain?: (s: BattleState) => void }) {
  const { c } = useTheme();
  const run = useBattleRun(battleId);
  const { phase, state, question, selected, verdict, answer } = run;
  const [leaving, setLeaving] = useState(false);
  // Per-question results seen this session (for the progress segments).
  const [mine, setMine] = useState<Record<number, boolean>>({});
  const [theirs, setTheirs] = useState<Record<number, boolean>>({});
  const [recorded, setRecorded] = useState<number | null>(null);
  const playing = phase === 'question' || phase === 'revealing';

  // Record each verdict once, when it arrives (state derived during render).
  if (verdict && question && recorded !== question.index) {
    setRecorded(question.index);
    setMine((m) => ({ ...m, [question.index]: verdict.correct }));
    if (verdict.bot) setTheirs((t) => ({ ...t, [question.index]: Boolean(verdict.bot?.correct) }));
  }

  // Android back asks first: leaving ends the run.
  useEffect(() => {
    if (!playing) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setLeaving(true);
      return true;
    });
    return () => sub.remove();
  }, [playing]);

  // A–D or 1–4 answers on a keyboard.
  useEffect(() => {
    if (Platform.OS !== 'web' || !playing || leaving) return;
    function onKey(e: KeyboardEvent) {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const i = '1234'.includes(e.key) ? Number(e.key) - 1 : OPTIONS.indexOf(e.key.toUpperCase() as Option);
      if (i >= 0 && OPTIONS[i]) answer(OPTIONS[i]);
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [playing, leaving, answer]);

  if (phase === 'error') {
    return (
      <Page focus>
        <EmptyState
          icon={<Flag size={24} strokeWidth={1.75} color={c.fg3} />}
          title="This battle can’t be opened"
          body={run.error ?? undefined}
          action={
            <Button variant="secondary" onPress={onExit}>
              Back to battle
            </Button>
          }
        />
      </Page>
    );
  }
  if (phase === 'loading' || !state) {
    return (
      <Page focus>
        <View style={{ gap: 14, paddingTop: 40 }}>
          <Skeleton height={36} radius={10} />
          <Skeleton height={90} radius={12} />
          {OPTIONS.map((o) => (
            <Skeleton key={o} height={54} radius={14} />
          ))}
        </View>
      </Page>
    );
  }
  if (phase === 'finished') return <BattleResults battleId={battleId} initialState={state} onExit={onExit} onPlayAgain={onPlayAgain} />;

  const mode = BATTLE_MODES[state.mode];
  const opponent = state.kind === 'live' ? state.players.find((p) => !p.me) : null;
  const index = question?.index ?? state.me.index;
  const total = state.total_questions;
  const revealed = phase === 'revealing' && verdict !== null;

  const segments = (results: Record<number, boolean>): Segment[] =>
    Array.from({ length: total ?? 0 }, (_, i) =>
      i in results ? (results[i] ? 'correct' : 'incorrect') : i === index ? 'current' : i < index ? 'skipped' : 'pending',
    );

  function optionState(opt: Option): OptionState {
    if (revealed && verdict) return opt === verdict.correctOption ? 'correct' : opt === verdict.selected ? 'incorrect' : 'dimmed';
    return selected === opt ? 'selected' : 'idle';
  }

  return (
    <Page focus>
      <TopBar
        backIcon="x"
        onBack={() => setLeaving(true)}
        title={`${categoryLabel(state.category_id)} · ${mode.label}`}
        subtitle={total ? `${index + 1} of ${total}` : `Question ${index + 1}`}
      />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: -8 }}>
        <PlayerScore name="You" avatarName={state.players.find((p) => p.me)?.username} score={state.me.score} done={revealed} />
        {state.mode === 'blitz' && run.perQuestionLeft !== null ? (
          <Countdown ring seconds={run.perQuestionLeft / 1000} total={state.per_q_sec ?? 20} warnAt={5} />
        ) : run.overallLeft !== null && (state.mode === 'rapid' || run.overallLeft < 120_000) ? (
          <Countdown seconds={run.overallLeft / 1000} warnAt={30} />
        ) : null}
        {state.kind === 'bot' && state.bot ? (
          <PlayerScore name={`${state.bot.username} bot`} bot score={state.bot.score} done={revealed || run.botLockedIn} right />
        ) : opponent ? (
          <PlayerScore
            name={opponent.username}
            score={opponent.score}
            done={opponent.finished}
            note={opponent.finished ? 'Finished' : opponent.started ? `On ${opponent.answered + 1}` : 'Joining…'}
            right
          />
        ) : state.kind === 'challenge' && state.me.role === 'challenger' ? (
          <PlayerScore name={state.players.find((p) => p.role === 'host')?.username ?? 'Challenger'} score={null} note="Score hidden" right />
        ) : (
          <T size={13} tone="fg3" align="right" style={{ flex: 1 }}>
            {battleTag(state)}
          </T>
        )}
      </View>

      {total ? (
        <View style={{ gap: 6 }}>
          <SegmentBar segments={segments(mine)} />
          {state.kind === 'bot' && <SegmentBar segments={segments(theirs)} />}
        </View>
      ) : null}

      {question && (
        <View style={{ gap: 16, paddingBottom: 16 }}>
          <T size={13} tone="fg3">
            {subjectName(question.subject)}
          </T>
          <T size={17} lh={27}>
            {question.question}
          </T>
          <View style={{ gap: 8 }}>
            {OPTIONS.map((opt) => (
              <MCQOption key={`${question.index}-${opt}`} letter={opt} state={optionState(opt)} disabled={phase !== 'question'} onPress={() => answer(opt)}>
                {question.options[opt]}
              </MCQOption>
            ))}
          </View>
          <T size={14} tone="fg3" style={{ minHeight: 23 }}>
            {revealed && verdict?.selected === null ? 'Time’s up' : (run.error ?? '')}
          </T>
        </View>
      )}

      <Sheet
        open={leaving}
        onClose={() => setLeaving(false)}
        title="Leave this battle?"
        footer={
          <>
            <Button size="lg" fullWidth onPress={() => setLeaving(false)}>
              Keep playing
            </Button>
            <Button
              variant="ghost"
              fullWidth
              onPress={() => {
                setLeaving(false);
                run.leave();
              }}
            >
              Leave
            </Button>
          </>
        }
      >
        <T size={15} tone="fg2">
          {state.kind === 'bot' ? 'Your practice game ends here.' : 'Leaving counts as finished. Questions you haven’t answered score nothing.'}
        </T>
      </Sheet>
    </Page>
  );
}
