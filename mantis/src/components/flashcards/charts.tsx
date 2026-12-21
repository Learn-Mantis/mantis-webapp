import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { T } from '@/components/ui/Text';
import { useTheme } from '@/lib/theme';

export interface Series {
  key: string;
  label: string;
  color: string;
}

/**
 * Stacked bar chart. Tap a bar to read its numbers (the caption shows the
 * selected bar, or the totals when nothing is selected).
 */
export function BarChart({
  data,
  series,
  labels,
  height = 120,
  format = (n) => String(n),
  totalLabel,
}: {
  data: { label: string; values: Record<string, number> }[];
  series: Series[];
  labels?: [string, string];
  height?: number;
  format?: (n: number) => string;
  totalLabel?: string;
}) {
  const { c } = useTheme();
  const [sel, setSel] = useState<number | null>(null);
  const totals = data.map((d) => series.reduce((a, s) => a + (d.values[s.key] ?? 0), 0));
  const max = Math.max(1, ...totals);
  const picked = sel != null ? data[sel] : null;
  const caption = picked
    ? `${picked.label}: ${series.map((s) => `${s.label} ${format(picked.values[s.key] ?? 0)}`).join(' · ')}`
    : `${totalLabel ?? 'Total'} ${format(totals.reduce((a, b) => a + b, 0))}`;

  return (
    <View style={{ gap: 8 }}>
      <View style={{ height, flexDirection: 'row', alignItems: 'flex-end', gap: data.length > 60 ? 1 : 2 }}>
        {data.map((d, i) => (
          <Pressable
            key={i}
            onPress={() => setSel(sel === i ? null : i)}
            style={{ flex: 1, height: '100%', justifyContent: 'flex-end', opacity: sel == null || sel === i ? 1 : 0.45 }}
          >
            {totals[i] === 0 ? (
              <View style={{ height: 2, borderRadius: 1, backgroundColor: c.track }} />
            ) : (
              <View style={{ height: `${Math.max(3, (totals[i] / max) * 100)}%`, borderRadius: 2, overflow: 'hidden', flexDirection: 'column-reverse' }}>
                {series.map((s) => {
                  const v = d.values[s.key] ?? 0;
                  return v ? <View key={s.key} style={{ flex: v, backgroundColor: s.color }} /> : null;
                })}
              </View>
            )}
          </Pressable>
        ))}
      </View>
      {labels && (
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <T size={11} tone="fg4">
            {labels[0]}
          </T>
          <T size={11} tone="fg4">
            {labels[1]}
          </T>
        </View>
      )}
      {series.length > 1 && <Legend series={series} />}
      <T size={12} tone="fg3">
        {caption}
      </T>
    </View>
  );
}

export function Legend({ series }: { series: Series[] }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
      {series.map((s) => (
        <View key={s.key} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: s.color }} />
          <T size={12} tone="fg2">
            {s.label}
          </T>
        </View>
      ))}
    </View>
  );
}

/** A full-width bar split into coloured parts (with a legend of counts). */
export function SplitBar({ parts }: { parts: { label: string; value: number; color: string }[] }) {
  const { c } = useTheme();
  const total = parts.reduce((a, p) => a + p.value, 0);
  return (
    <View style={{ gap: 10 }}>
      <View style={{ height: 12, borderRadius: 6, overflow: 'hidden', flexDirection: 'row', backgroundColor: c.track }}>
        {total > 0 && parts.map((p) => (p.value ? <View key={p.label} style={{ flex: p.value, backgroundColor: p.color }} /> : null))}
      </View>
      {parts.map((p) => (
        <View key={p.label} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: p.color }} />
          <T size={14} style={{ flex: 1 }}>
            {p.label}
          </T>
          <T size={14} mono tone="fg2">
            {p.value.toLocaleString()}
          </T>
          <T size={12} mono tone="fg3" style={{ width: 44, textAlign: 'right' }}>
            {total ? `${Math.round((p.value / total) * 100)}%` : '–'}
          </T>
        </View>
      ))}
    </View>
  );
}

/** GitHub-style year calendar: one square per day, darker = more reviews. */
export function Heatmap({ days }: { days: { date: string; reviews: number }[] }) {
  const { c, theme } = useTheme();
  const [sel, setSel] = useState<{ date: string; reviews: number } | null>(null);
  if (!days.length) return null;
  const max = Math.max(1, ...days.map((d) => d.reviews));
  // Pad the start so columns are whole weeks (Monday first).
  const first = new Date(`${days[0].date}T00:00:00`);
  const pad = (first.getDay() + 6) % 7;
  const cells: ({ date: string; reviews: number } | null)[] = [...Array(pad).fill(null), ...days];
  const weeks: (typeof cells)[] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  const shade = (n: number) => {
    if (!n) return c.track;
    const t = n / max;
    const alpha = 0.25 + 0.75 * Math.min(1, t);
    return theme === 'dark' ? `rgba(128,197,56,${alpha})` : `rgba(38,115,51,${alpha})`;
  };
  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: 'row', gap: 2 }}>
        {weeks.map((w, i) => (
          <View key={i} style={{ flex: 1, gap: 2 }}>
            {Array.from({ length: 7 }, (_, j) => {
              const d = w[j];
              return (
                <Pressable
                  key={j}
                  disabled={!d}
                  onPress={() => d && setSel(d)}
                  style={{ aspectRatio: 1, borderRadius: 2, backgroundColor: d ? shade(d.reviews) : 'transparent', borderWidth: sel && d && sel.date === d.date ? 1 : 0, borderColor: c.fg }}
                />
              );
            })}
          </View>
        ))}
      </View>
      <T size={12} tone="fg3">
        {sel
          ? `${new Date(`${sel.date}T00:00:00`).toDateString()}: ${sel.reviews} ${sel.reviews === 1 ? 'review' : 'reviews'}`
          : `${days.filter((d) => d.reviews > 0).length} of the last ${days.length} days studied · tap a day`}
      </T>
    </View>
  );
}
