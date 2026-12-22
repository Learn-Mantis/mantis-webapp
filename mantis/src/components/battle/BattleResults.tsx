import { router } from 'expo-router';
import { BookmarkPlus, Check } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { ChallengeLinks } from '@/components/battle/ChallengeLinks';
import { battleTag, BotAvatar } from '@/components/battle/shared';
import { RankBadge } from '@/components/RankBadge';
import { Button } from '@/components/ui/controls';
import { Page } from '@/components/ui/Page';
import { Explanation, MCQOption, ResultIcon } from '@/components/ui/Quiz';
import { Sheet } from '@/components/ui/Sheet';
import { Avatar, Card, H2, ListRow, RatingDelta, Skeleton, StatTile } from '@/components/ui/surfaces';
import { T } from '@/components/ui/Text';
import { useToast } from '@/components/ui/toast';
import { useSession } from '@/features/auth/session';
import { battleApi, type BattleState, type ReviewItem } from '@/features/battle/api';
import { useBattleChannel } from '@/features/battle/live';
import { addMistake } from '@/features/flashcards/api';
import { useFlashcards } from '@/features/flashcards/store';
import { BATTLE_MODES } from '@/lib/config/battle-modes';
import { categoryLabel, subjectName } from '@/lib/config/subjects';
import { useTheme } from '@/lib/theme';

function avgSeconds(items: ReviewItem[], who: 'mine' | 'theirs'): string {
  const answered = items.map((i) => i[who]).filter((a) => a && a.selected);
  if (!answered.length) return '–';
  return (answered.reduce((s, a) => s + (a?.response_ms ?? 0), 0) / answered.length / 1000).toFixed(1);
}

export function BattleResults({
  battleId,
  initialState,
  onExit,
  onPlayAgain,
}: {
  battleId: string;
  initialState: BattleState;
  onExit: () => void;
  onPlayAgain?: (s: BattleState) => void;
}) {
  const { c } = useTheme();
  const toast = useToast();
  const { isGuest } = useSession();
  const { reload } = useFlashcards();
  const [state, setState] = useState(initialState);
  const [review, setReview] = useState<ReviewItem[] | null>(null);
  const [open, setOpen] = useState<ReviewItem | null>(null);
  const [saved, setSaved] = useState<Record<number, 'saving' | 'saved'>>({});

  const waiting = state.kind === 'live' && state.status !== 'finished';

  const refresh = () => {
    battleApi
      .state(battleId)
      .then((s) => {
        setState(s);
        if (s.status === 'finished' || s.kind !== 'live') return battleApi.review(battleId).then(setReview);
      })
      .catch(() => {});
  };
  useBattleChannel(battleId, waiting, refresh);

  useEffect(() => {
    let stopped = false;
    battleApi.state(battleId).then((s) => !stopped && setState(s)).catch(() => {});
    battleApi
      .review(battleId)
      .then((r) => !stopped && setReview(r))
      .catch(() => !stopped && setReview([]));
    return () => {
      stopped = true;
    };
  }, [battleId]);

  // Live: wait for the opponent, then reload the review with their answers.
  useEffect(() => {
    if (!waiting) return;
    const id = setInterval(refresh, 2500);
    return () => clearInterval(id);
  }, [waiting, battleId]); // eslint-disable-line react-hooks/exhaustive-deps

  const isHost = state.kind === 'challenge' && state.me.role === 'host';
  const isChallenger = state.kind === 'challenge' && state.me.role === 'challenger';
  const opponent = state.kind === 'live' ? state.players.find((p) => !p.me) : isChallenger ? state.players.find((p) => p.role === 'host') : null;
  const oppName = state.kind === 'bot' ? `${state.bot?.username ?? ''} bot` : (opponent?.username ?? '');
  const oppScore = state.kind === 'bot' ? (state.bot?.score ?? 0) : (opponent?.score ?? 0);
  const answered = state.me.answered;
  const accuracy = answered ? Math.round((state.me.score / answered) * 100) : 0;
  const delta = state.me.rating_delta ?? 0;
  const outcome = state.me.outcome;
  const showTheirs = state.kind !== 'challenge' || isChallenger;

  const title = waiting
    ? `Waiting for ${oppName}`
    : isHost
      ? 'Send this to a friend'
      : isChallenger
        ? outcome === 'win'
          ? `You beat ${oppName}`
          : outcome === 'loss'
            ? `${oppName} wins`
            : 'Dead even'
        : state.kind === 'bot'
          ? outcome === 'win'
            ? 'You beat the bot'
            : outcome === 'loss'
              ? 'The bot wins this one'
              : 'Draw'
          : outcome === 'win'
            ? 'You won'
            : outcome === 'loss'
              ? 'You lost'
              : 'Draw';

  async function saveMistake(item: ReviewItem) {
    if (saved[item.index]) return;
    setSaved((s) => ({ ...s, [item.index]: 'saving' }));
    try {
      await addMistake({
        question: item.question,
        answer: `${item.correct_option}. ${item.options[item.correct_option]}`,
        explanation: item.explanation ?? undefined,
        subject: item.subject,
      });
      setSaved((s) => ({ ...s, [item.index]: 'saved' }));
      toast('Saved to mistake notebook');
      reload();
    } catch {
      setSaved(({ [item.index]: _, ...rest }) => rest);
      toast('Could not save. Check your connection.', 'error');
    }
  }

  async function saveAllWrong() {
    for (const item of (review ?? []).filter((r) => !r.mine?.correct && !saved[r.index])) await saveMistake(item);
  }

  const wrong = (review ?? []).filter((r) => r.mine && !r.mine.correct);
  const meta = `${categoryLabel(state.category_id)} · ${BATTLE_MODES[state.mode].label}${state.kind === 'bot' ? ' · Practice' : state.rated ? '' : ' · Friendly'}`;

  return (
    <Page focus>
      <View style={{ alignItems: 'center', gap: 10, paddingTop: 16 }}>
        <T size={14} tone="fg3" align="center">
          {meta}
        </T>
        <T size={34} lh={40} weight={600} tracking={-0.7} align="center">
          {title}
        </T>
        {isHost ? (
          <T size={15} tone="fg3" align="center">
            {`You scored ${state.me.score}${state.total_questions ? ` of ${state.total_questions}` : ''}. Friends play the same questions.`}
          </T>
        ) : (
          <>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16, marginTop: 8 }}>
              <Avatar name={state.players.find((p) => p.me)?.username ?? 'You'} size={40} />
              <T size={34} lh={40} mono tracking={-1}>
                {`${state.me.score} – ${waiting ? '…' : oppScore}`}
              </T>
              {state.kind === 'bot' ? <BotAvatar size={40} /> : <Avatar name={oppName || '?'} size={40} />}
            </View>
            <T size={13} tone="fg3" align="center">
              {`vs ${oppName}${waiting && opponent && !opponent.finished ? ` · on question ${opponent.answered + 1}` : ''}`}
            </T>
          </>
        )}
      </View>

      {isHost && <ChallengeLinks battleId={battleId} expiresAt={state.link_expires_at} rated={state.rated} questionCount={state.total_questions} />}

      {state.rated && !waiting && state.me.rating_delta !== null && !(isHost && delta === 0) && (
        <Card style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <View style={{ gap: 4 }}>
            <T size={13} tone="fg3">
              Rating
            </T>
            <T size={21} mono>
              {(state.me.rating_before + delta).toLocaleString('en-IN')}
            </T>
          </View>
          <View style={{ alignItems: 'flex-end', gap: 6 }}>
            <RatingDelta value={delta} size="lg" />
            <RankBadge rating={state.me.rating_before + delta} />
          </View>
        </Card>
      )}
      {!state.rated && state.kind !== 'bot' && !isHost && (
        <T size={13} tone="fg3" align="center">
          {`${battleTag(state)} · ratings unchanged`}
        </T>
      )}

      {isChallenger && review ? (
        <Card style={{ padding: 20, paddingBottom: 8 }}>
          {(
            [
              ['', 'You', oppName],
              ['Correct', `${state.me.score}/${answered}`, `${oppScore}/${opponent?.answered ?? 0}`],
              ['Accuracy', `${accuracy}%`, `${opponent?.answered ? Math.round((oppScore / opponent.answered) * 100) : 0}%`],
              ['Avg time', `${avgSeconds(review, 'mine')}s`, `${avgSeconds(review, 'theirs')}s`],
            ] as const
          ).map(([label, a, b], i) => (
            <View key={label || 'head'} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 10, borderBottomWidth: i < 3 ? 1 : 0, borderColor: c.line }}>
              <T size={i ? 15 : 13} mono={i > 0} tone={i ? 'fg' : 'fg2'} align="center" style={{ flex: 1 }}>
                {a}
              </T>
              <T size={12} tone="fg3" align="center" style={{ width: 70 }}>
                {label}
              </T>
              <T size={i ? 15 : 13} mono={i > 0} tone={i ? 'fg' : 'fg2'} align="center" numberOfLines={1} style={{ flex: 1 }}>
                {b}
              </T>
            </View>
          ))}
        </Card>
      ) : !isHost ? (
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <StatTile label="Accuracy" value={accuracy} unit="%" />
          <StatTile label="Avg time" value={review ? avgSeconds(review, 'mine') : '–'} unit="s" />
        </View>
      ) : null}

      {isGuest && (
        <Card sunken style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <T size={14} tone="fg2" style={{ flex: 1 }}>
            Sign up to keep your rating and battles.
          </T>
          <Button size="sm" onPress={() => router.push('/signup')}>
            Sign up
          </Button>
        </Card>
      )}

      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 36 }}>
        <H2>Questions</H2>
        {wrong.length > 0 && (
          <Button size="sm" variant="soft" disabled={wrong.every((w) => saved[w.index])} onPress={saveAllWrong}>
            {wrong.every((w) => saved[w.index] === 'saved') ? 'Mistakes saved' : `Save ${wrong.length} ${wrong.length === 1 ? 'mistake' : 'mistakes'}`}
          </Button>
        )}
      </View>
      {review === null ? (
        <Skeleton height={160} radius={16} />
      ) : (
        <Card flush>
          {showTheirs && (
            <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 14, paddingHorizontal: 16, paddingTop: 10 }}>
              {['You', state.kind === 'bot' ? 'Bot' : 'Opp'].map((h) => (
                <T key={h} size={11} tone="fg3" align="center" style={{ width: 24 }}>
                  {h}
                </T>
              ))}
            </View>
          )}
          {review.map((item, i) => (
            <ListRow
              key={item.index}
              divider={i < review.length - 1}
              title={`${item.index + 1}. ${subjectName(item.subject)}`}
              subtitle={item.question}
              onPress={() => setOpen(item)}
              trailing={
                <View style={{ flexDirection: 'row', gap: 15 }}>
                  <ResultIcon ok={item.mine ? item.mine.correct : null} />
                  {showTheirs && <ResultIcon ok={item.theirs ? item.theirs.correct : null} />}
                </View>
              }
            />
          ))}
        </Card>
      )}

      <View style={{ gap: 8 }}>
        {onPlayAgain && !waiting && !isHost && (
          <Button size="lg" fullWidth onPress={() => onPlayAgain(state)}>
            Play again
          </Button>
        )}
        <Button variant="ghost" fullWidth onPress={onExit}>
          Done
        </Button>
      </View>

      <Sheet open={open !== null} onClose={() => setOpen(null)} title={open ? `Question ${open.index + 1}` : ''}>
        {open && (
          <>
            <T size={17} lh={27}>
              {open.question}
            </T>
            <View style={{ gap: 8 }}>
              {(['A', 'B', 'C', 'D'] as const).map((o) => (
                <MCQOption
                  key={o}
                  letter={o}
                  state={o === open.correct_option ? 'correct' : o === open.mine?.selected ? 'incorrect' : 'dimmed'}
                  note={open.mine?.selected === o ? 'You' : open.theirs?.selected === o ? 'Them' : undefined}
                >
                  {open.options[o]}
                </MCQOption>
              ))}
            </View>
            {open.mine && !open.mine.selected && (
              <T size={14} tone="fg3">
                Not answered
              </T>
            )}
            {open.explanation && (
              <Explanation answerLetter={open.correct_option} answerText={open.options[open.correct_option]}>
                {open.explanation}
              </Explanation>
            )}
            {!open.mine?.correct && (
              <Button
                variant="secondary"
                fullWidth
                disabled={Boolean(saved[open.index])}
                onPress={() => saveMistake(open)}
                icon={saved[open.index] === 'saved' ? <Check size={16} color={c.fg4} /> : <BookmarkPlus size={16} color={c.fg} />}
              >
                {saved[open.index] === 'saved' ? 'Saved' : 'Save to mistake notebook'}
              </Button>
            )}
          </>
        )}
      </Sheet>
    </Page>
  );
}
