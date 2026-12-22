import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { Flame, Sparkles, Target, Timer, Trophy } from 'lucide-react-native';
import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { BarChart, Heatmap, SplitBar, type Series } from '@/components/flashcards/charts';
import { Button, SegmentedControl } from '@/components/ui/controls';
import { Picker } from '@/components/ui/Field';
import { Page, TopBar } from '@/components/ui/Page';
import { Card, EmptyState, H2, ListRow, ProgressBar, Skeleton, StatTile } from '@/components/ui/surfaces';
import { T } from '@/components/ui/Text';
import { analytics as fetchAnalytics, flattenTree, type Analytics, type DeckNode } from '@/features/flashcards/api';
import { useFlashcards } from '@/features/flashcards/store';
import { ANTENNA, useTheme } from '@/lib/theme';

type Period = '30' | '90' | '365' | '0';
const PERIOD_LABEL: Record<Period, string> = { '30': 'last month', '90': 'last 3 months', '365': 'last year', '0': 'all time' };
const WINDOWS: Record<string, string> = { today: 'Today', yesterday: 'Yesterday', week: 'Last week', month: 'Last month', year: 'Last year' };
const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '–');
const short = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
function duration(ms: number) {
  if (ms < 60000) return `${Math.round(ms / 1000)}s`;
  const m = Math.round(ms / 60000);
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}
function level(xp: number) {
  const lv = Math.floor(Math.sqrt(xp / 50)) + 1;
  const from = 50 * (lv - 1) ** 2;
  const to = 50 * lv ** 2;
  return { lv, progress: ((xp - from) / (to - from)) * 100, left: to - xp };
}

export default function StatsScreen() {
  const { c } = useTheme();
  const params = useLocalSearchParams<{ deck?: string }>();
  const { tree } = useFlashcards();
  const [deck, setDeck] = useState(params.deck ?? '');
  // "By deck" rows link to this same screen with another deck.
  const [lastParam, setLastParam] = useState(params.deck);
  if (params.deck !== lastParam) {
    setLastParam(params.deck);
    setDeck(params.deck ?? '');
  }
  const [period, setPeriod] = useState<Period>('30');
  const [data, setData] = useState<Analytics | null>(null);
  const [loadedFor, setLoadedFor] = useState('');
  const [error, setError] = useState<string | null>(null);
  const key = `${deck}:${period}`;
  const loading = loadedFor !== key;

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      fetchAnalytics(deck || null, Number(period))
        .then((a) => {
          if (!alive) return;
          setData(a);
          setError(null);
          setLoadedFor(key);
        })
        .catch((e) => {
          if (!alive) return;
          setError(e instanceof Error ? e.message : 'Could not load stats');
          setLoadedFor(key);
        });
      return () => {
        alive = false;
      };
    }, [deck, period, key]),
  );

  const flat = useMemo(() => flattenTree(tree), [tree]);
  const deckOptions = [{ value: '', label: 'All decks' }, ...flat.map((n) => ({ value: n.deck.id, label: `${'   '.repeat(n.depth)}${n.deck.title}` }))];

  const S = {
    learn: { key: 'learn', label: 'Learning', color: c.onInfo },
    young: { key: 'young', label: 'Young', color: c.accent },
    mature: { key: 'mature', label: 'Mature', color: c.onCorrect },
    relearn: { key: 'relearn', label: 'Relearning', color: c.incorrectSolid },
  } satisfies Record<string, Series>;

  return (
    <Page focus>
      <TopBar onBack={() => (router.canGoBack() ? router.back() : router.replace('/flashcards'))} title="Statistics" subtitle={PERIOD_LABEL[period]} />
      <Picker label="Deck" value={deck} options={deckOptions} onChange={setDeck} />
      <SegmentedControl
        value={period}
        onChange={setPeriod}
        options={[
          { value: '30', label: '1 month' },
          { value: '90', label: '3 months' },
          { value: '365', label: '1 year' },
          { value: '0', label: 'All' },
        ]}
      />

      {error ? (
        <Card>
          <EmptyState compact icon={<Target size={24} strokeWidth={1.75} color={c.fg3} />} title="Couldn’t load stats" body={error} />
        </Card>
      ) : !data ? (
        <Skeleton height={220} radius={16} />
      ) : (
        <View style={{ gap: 16, opacity: loading ? 0.5 : 1 }}>
          {loading && <ActivityIndicator color={c.fg3} />}
          <Body data={data} S={S} flat={flat} deckId={deck} period={period} />
        </View>
      )}
    </Page>
  );
}

function Body({
  data: a,
  S,
  flat,
  deckId,
  period,
}: {
  data: Analytics;
  S: Record<'learn' | 'young' | 'mature' | 'relearn', Series>;
  flat: DeckNode[];
  deckId: string;
  period: Period;
}) {
  const { c } = useTheme();
  const lv = level(a.total_xp);
  const sum = a.summary;
  const reviewsPer = (n: number) => (a.bucket_days === 1 ? `${n}/day` : `${n}/${a.bucket_days === 7 ? 'week' : 'month'}`);
  const monthRet = a.retention.find((r) => r.window === 'month');
  const histLabels: [string, string] = a.history.length ? [short(a.history[0].date), 'Today'] : ['', ''];

  // Per-deck table: the selected deck's children, or top-level decks.
  const byDeck = new Map(a.decks.map((d) => [d.id, d]));
  const roll = (n: DeckNode) => {
    const ids = flattenTree([n]).map((x) => x.deck.id);
    return ids.reduce(
      (t, id) => {
        const d = byDeck.get(id);
        if (!d) return t;
        return {
          cards: t.cards + d.cards,
          mature: t.mature + d.mature,
          reviews: t.reviews + d.reviews,
          pass: t.pass + d.review_pass,
          total: t.total + d.review_total,
          ms: t.ms + d.time_ms,
        };
      },
      { cards: 0, mature: 0, reviews: 0, pass: 0, total: 0, ms: 0 },
    );
  };
  const selected = flat.find((n) => n.deck.id === deckId);
  const deckRows = (selected ? selected.children : flat.filter((n) => n.depth === 0)).map((n) => ({ n, r: roll(n) }));

  if (a.total_reviews === 0 && a.counts.total === 0) {
    return (
      <Card>
        <EmptyState compact icon={<Target size={24} strokeWidth={1.75} color={c.fg3} />} title="No cards here yet" body="Add a deck and study a few cards: your stats build up from there." />
      </Card>
    );
  }

  return (
    <>
      {/* Score */}
      <Card style={{ gap: 12 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Trophy size={18} strokeWidth={1.75} color={ANTENNA} />
          <T size={17} weight={600} style={{ flex: 1 }}>{`Level ${lv.lv}`}</T>
          <T size={14} mono tone="fg2">{`${a.total_xp.toLocaleString()} XP`}</T>
        </View>
        <ProgressBar progress={lv.progress} tone="highlight" />
        <T size={12} tone="fg3">{`${lv.left.toLocaleString()} XP to level ${lv.lv + 1} · Again 5, Hard 10, Good / Easy 15`}</T>
      </Card>

      <View style={{ flexDirection: 'row', gap: 10 }}>
        <StatTile icon={<Flame size={16} strokeWidth={1.75} color={ANTENNA} fill={ANTENNA} />} label="Streak" value={a.streak.current} unit={`best ${a.streak.longest}`} />
        <StatTile icon={<Sparkles size={16} strokeWidth={1.75} color={c.fg3} />} label="XP" value={sum.xp.toLocaleString()} unit={PERIOD_LABEL[period].replace('last ', '')} />
      </View>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <StatTile label="Reviews" value={sum.reviews.toLocaleString()} unit={`${(sum.reviews / Math.max(1, sum.days_in_period)).toFixed(1)}/day`} />
        <StatTile icon={<Timer size={16} strokeWidth={1.75} color={c.fg3} />} label="Time" value={duration(sum.time_ms)} unit={`${sum.avg_seconds}s/card`} />
      </View>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <StatTile label="Days studied" value={`${sum.days_studied}/${sum.days_in_period}`} unit={pct(sum.days_studied, sum.days_in_period)} />
        <StatTile label="Retention" value={monthRet ? pct(monthRet.young_pass + monthRet.mature_pass, monthRet.young_total + monthRet.mature_total) : '–'} unit="last month" />
      </View>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <StatTile label="New cards learned" value={sum.introduced.toLocaleString()} />
        <StatTile label="Again rate" value={pct(sum.again, sum.reviews)} unit={`${sum.again} times`} />
      </View>

      <H2>Study calendar</H2>
      <Card>
        <Heatmap days={a.calendar} />
      </Card>

      <H2>Reviews</H2>
      <Card>
        <BarChart
          data={a.history.map((h) => ({ label: short(h.date), values: { learn: h.learn, young: h.young, mature: h.mature, relearn: h.relearn } }))}
          series={[S.learn, S.young, S.mature, S.relearn]}
          labels={histLabels}
          totalLabel="Reviews"
        />
        <T size={12} tone="fg3" style={{ marginTop: 6 }}>{`Average ${reviewsPer(Math.round(sum.reviews / Math.max(1, a.history.length)))} · tap a bar for details`}</T>
      </Card>

      <H2>Time studied</H2>
      <Card>
        <BarChart
          data={a.history.map((h) => ({ label: short(h.date), values: { min: Math.round(h.time_ms / 60000) } }))}
          series={[{ key: 'min', label: 'Minutes', color: c.onInfo }]}
          labels={histLabels}
          format={(n) => `${n} min`}
          totalLabel="Total"
        />
      </Card>

      <H2>New cards introduced</H2>
      <Card>
        <BarChart
          data={a.history.map((h) => ({ label: short(h.date), values: { n: h.introduced } }))}
          series={[{ key: 'n', label: 'New cards', color: S.learn.color }]}
          labels={histLabels}
          totalLabel="New cards"
        />
      </Card>

      <H2>Coming up</H2>
      <Card>
        <BarChart
          data={a.forecast.map((f) => ({ label: f.day === 0 ? 'Today' : f.day === 1 ? 'Tomorrow' : `In ${f.day} days`, values: { due: f.due } }))}
          series={[{ key: 'due', label: 'Due', color: c.onCorrect }]}
          labels={['Today', `In ${a.forecast.length} days`]}
          totalLabel="Due in this range"
        />
        <View style={{ flexDirection: 'row', gap: 16, marginTop: 10 }}>
          <T size={13} tone="fg2">{`Tomorrow ${a.forecast[1]?.due ?? 0}`}</T>
          <T size={13} tone="fg2">{`Next 7 days ${a.forecast.slice(1, 8).reduce((x, f) => x + f.due, 0)}`}</T>
          {a.overdue > 0 && <T size={13} tone="onIncorrect">{`Overdue ${a.overdue}`}</T>}
        </View>
      </Card>

      <H2>True retention</H2>
      <Card flush>
        <View style={{ flexDirection: 'row', paddingHorizontal: 16, paddingVertical: 10, borderBottomWidth: 1, borderColor: c.line }}>
          <T size={12} tone="fg3" style={{ flex: 1.3 }}>
            {' '}
          </T>
          {['Young', 'Mature', 'Total'].map((h) => (
            <T key={h} size={12} weight={600} tone="fg2" style={{ flex: 1, textAlign: 'right' }}>
              {h}
            </T>
          ))}
        </View>
        {a.retention.map((r, i) => (
          <View key={r.window} style={{ flexDirection: 'row', paddingHorizontal: 16, paddingVertical: 10, borderBottomWidth: i < a.retention.length - 1 ? 1 : 0, borderColor: c.line }}>
            <T size={13} style={{ flex: 1.3 }}>
              {WINDOWS[r.window]}
            </T>
            {(
              [
                [r.young_pass, r.young_total],
                [r.mature_pass, r.mature_total],
                [r.young_pass + r.mature_pass, r.young_total + r.mature_total],
              ] as const
            ).map(([p, t], j) => (
              <View key={j} style={{ flex: 1, alignItems: 'flex-end' }}>
                <T size={13} mono>
                  {pct(p, t)}
                </T>
                <T size={11} mono tone="fg4">
                  {t}
                </T>
              </View>
            ))}
          </View>
        ))}
      </Card>
      <T size={12} tone="fg3" style={{ marginTop: -8 }}>
        Share of review cards you remembered (anything but Again). Anki aims for 85–90%.
      </T>

      <H2>Answer buttons</H2>
      <Card style={{ gap: 14 }}>
        {(['learn', 'young', 'mature', 'relearn'] as const).map((k) => {
          const b = a.buttons[k];
          if (!b) return null;
          const total = b['1'] + b['2'] + b['3'] + b['4'];
          const cols = [c.incorrectSolid, c.fg4, c.onCorrect, c.onInfo];
          return (
            <View key={k} style={{ gap: 6 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <T size={13} weight={500}>
                  {S[k].label}
                </T>
                <T size={12} tone="fg3">{`${pct(total - b['1'], total)} correct · ${total}`}</T>
              </View>
              <View style={{ height: 10, borderRadius: 5, overflow: 'hidden', flexDirection: 'row', backgroundColor: c.track }}>
                {(['1', '2', '3', '4'] as const).map((r, i) => (b[r] ? <View key={r} style={{ flex: b[r], backgroundColor: cols[i] }} /> : null))}
              </View>
              <T size={11} mono tone="fg3">{`Again ${pct(b['1'], total)} · Hard ${pct(b['2'], total)} · Good ${pct(b['3'], total)} · Easy ${pct(b['4'], total)}`}</T>
            </View>
          );
        })}
        {Object.keys(a.buttons).length === 0 && <T size={13} tone="fg3">No answers in this period.</T>}
      </Card>

      <H2>Time of day</H2>
      <Card>
        <BarChart
          data={a.hours.map((h) => ({ label: `${h.hour}:00 (${pct(h.correct, h.reviews)} correct)`, values: { ok: h.correct, bad: h.reviews - h.correct } }))}
          series={[
            { key: 'ok', label: 'Remembered', color: c.accent },
            { key: 'bad', label: 'Forgot', color: c.incorrectSolid },
          ]}
          labels={['0:00', '23:00']}
          height={90}
          totalLabel="Reviews"
        />
        <T size={12} tone="fg3" style={{ marginTop: 6 }}>
          {(() => {
            const good = a.hours.filter((h) => h.reviews >= 10).sort((x, y) => y.correct / y.reviews - x.correct / x.reviews)[0];
            return good ? `You remember best around ${good.hour}:00 (${pct(good.correct, good.reviews)}).` : 'Study more to see your best hours.';
          })()}
        </T>
      </Card>

      <H2>Day of week</H2>
      <Card>
        <BarChart
          data={a.weekdays.map((w) => ({ label: `${DOW[w.dow - 1]} (${pct(w.correct, w.reviews)} correct)`, values: { ok: w.correct, bad: w.reviews - w.correct } }))}
          series={[
            { key: 'ok', label: 'Remembered', color: c.accent },
            { key: 'bad', label: 'Forgot', color: c.incorrectSolid },
          ]}
          labels={['Mon', 'Sun']}
          height={80}
          totalLabel="Reviews"
        />
      </Card>

      <H2>Card states</H2>
      <Card>
        <SplitBar
          parts={[
            { label: 'New', value: a.counts.new, color: c.onInfo },
            { label: 'Learning', value: a.counts.learning, color: c.highlight },
            { label: 'Relearning', value: a.counts.relearning, color: c.incorrectSolid },
            { label: 'Young (< 21 days)', value: a.counts.young, color: c.accent },
            { label: 'Mature (21+ days)', value: a.counts.mature, color: c.onCorrect },
            { label: 'Suspended', value: a.counts.suspended, color: c.fg4 },
          ]}
        />
        <T size={12} tone="fg3" style={{ marginTop: 10 }}>
          {`${a.counts.total.toLocaleString()} cards · ${a.counts.buried} buried · ${a.counts.leeches} leeches (forgotten 8+ times)`}
        </T>
      </Card>

      <H2>Intervals</H2>
      <Card>
        <BarChart
          data={a.intervals.map((i) => ({ label: i.label, values: { n: i.cards } }))}
          series={[{ key: 'n', label: 'Cards', color: c.onCorrect }]}
          labels={['1 day', '1 year+']}
          height={90}
          totalLabel="Review cards"
        />
        <T size={12} tone="fg3" style={{ marginTop: 6 }}>
          {`Average interval ${a.averages.interval ?? 0} days · longest ${a.averages.longest_interval} days`}
        </T>
      </Card>

      <H2>Ease</H2>
      <Card>
        <BarChart
          data={a.ease.map((e) => ({ label: `${Math.round(e.ease * 100)}%`, values: { n: e.cards } }))}
          series={[{ key: 'n', label: 'Cards', color: c.onInfo }]}
          labels={a.ease.length ? [`${Math.round(a.ease[0].ease * 100)}%`, `${Math.round(a.ease[a.ease.length - 1].ease * 100)}%`] : ['', '']}
          height={80}
          totalLabel="Review cards"
        />
        <T size={12} tone="fg3" style={{ marginTop: 6 }}>
          {`Average ease ${a.averages.ease != null ? Math.round(a.averages.ease * 100) : '–'}% · ${a.averages.reps_per_card ?? 0} reviews per studied card. Low ease means a card keeps tripping you up.`}
        </T>
      </Card>

      {a.hardest.length > 0 && (
        <>
          <H2>Hardest cards</H2>
          <Card flush>
            {a.hardest.map((h, i) => (
              <ListRow
                key={h.id}
                title={h.front || '(image card)'}
                subtitle={`${h.deck} · ease ${Math.round(Number(h.ease) * 100)}% · ${h.reps} reviews`}
                trailing={
                  <T size={13} mono tone={h.lapses >= 8 ? 'onIncorrect' : 'fg2'}>
                    {`${h.lapses}×`}
                  </T>
                }
                chevron
                divider={i < a.hardest.length - 1}
                onPress={() => router.push(`/deck/${h.deck_id}`)}
              />
            ))}
          </Card>
          <T size={12} tone="fg3" style={{ marginTop: -8 }}>
            Times forgotten. Cards at 8+ are leeches: rewrite them or add a mnemonic.
          </T>
        </>
      )}

      {deckRows.length > 0 && (
        <>
          <H2>By deck</H2>
          <Card flush>
            {deckRows.map(({ n, r }, i) => (
              <ListRow
                key={n.deck.id}
                title={n.deck.title}
                subtitle={`${r.cards} cards · ${pct(r.mature, r.cards)} mature · ${r.reviews} reviews · ${duration(r.ms)}`}
                trailing={
                  <T size={13} mono tone="fg2">
                    {pct(r.pass, r.total)}
                  </T>
                }
                chevron
                divider={i < deckRows.length - 1}
                onPress={() => router.push(`/stats?deck=${n.deck.id}`)}
              />
            ))}
          </Card>
          <T size={12} tone="fg3" style={{ marginTop: -8 }}>
            Right: retention on review cards in this period.
          </T>
        </>
      )}

      <Button variant="ghost" fullWidth onPress={() => router.push('/flashcard-settings')}>
        Study options
      </Button>
    </>
  );
}
