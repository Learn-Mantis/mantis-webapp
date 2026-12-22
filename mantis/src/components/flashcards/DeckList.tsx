import { router } from 'expo-router';
import { ChevronDown, ChevronRight, Folder, Layers } from 'lucide-react-native';
import { Pressable, useWindowDimensions, View } from 'react-native';
import { Card } from '@/components/ui/surfaces';
import { T } from '@/components/ui/Text';
import type { DeckNode } from '@/features/flashcards/api';
import { useDownloads } from '@/features/flashcards/offline';
import { useFlashcards } from '@/features/flashcards/store';
import { useTheme } from '@/lib/theme';

const COLS = [
  { key: 'new', label: 'New' },
  { key: 'learn', label: 'Learn' },
  { key: 'review', label: 'Due' },
] as const;

/** Rows a collapsible tree shows: children only under open parents. */
function visible(nodes: DeckNode[], collapsed: Set<string>): DeckNode[] {
  return nodes.flatMap((n) => (collapsed.has(n.deck.id) ? [n] : [n, ...visible(n.children, collapsed)]));
}

/** Nested decks with Anki's New / Learn / Due counts. Folders fold open and shut. */
export function DeckList({ nodes }: { nodes: DeckNode[] }) {
  const { c } = useTheme();
  const { collapsed, toggleCollapsed } = useFlashcards();
  const downloads = useDownloads().index;
  const { width } = useWindowDimensions();
  const col = width < 480 ? 34 : 48;
  const rows = visible(nodes, collapsed);
  const base = nodes[0]?.depth ?? 0;
  const color = { new: c.onInfo, learn: c.onIncorrect, review: c.onCorrect };

  return (
    <Card flush>
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end', paddingRight: 16, paddingTop: 10 }}>
        {COLS.map((h) => (
          <T key={h.key} size={11} tone="fg3" align="right" style={{ width: col }}>
            {h.label}
          </T>
        ))}
      </View>
      {rows.map((n, i) => {
        const folder = n.children.length > 0;
        const shut = collapsed.has(n.deck.id);
        const depth = n.depth - base;
        const Icon = folder ? Folder : Layers;
        return (
          <View key={n.deck.id} style={{ flexDirection: 'row', alignItems: 'stretch', paddingLeft: depth * 14, borderBottomWidth: i < rows.length - 1 ? 1 : 0, borderColor: c.line }}>
            {folder ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${shut ? 'Expand' : 'Collapse'} ${n.deck.title}`}
                accessibilityState={{ expanded: !shut }}
                onPress={() => toggleCollapsed(n.deck.id)}
                style={({ pressed }) => ({ width: 40, alignItems: 'center', justifyContent: 'center', backgroundColor: pressed ? c.hover : 'transparent' })}
              >
                {shut ? <ChevronRight size={18} strokeWidth={2} color={c.fg3} /> : <ChevronDown size={18} strokeWidth={2} color={c.fg3} />}
              </Pressable>
            ) : (
              <View style={{ width: 40, alignItems: 'center', justifyContent: 'center' }}>
                <Icon size={16} strokeWidth={1.75} color={c.fg4} />
              </View>
            )}
            <Pressable
              accessibilityRole="link"
              onPress={() => router.push(`/deck/${n.deck.id}`)}
              style={({ pressed }) => ({ flex: 1, minWidth: 0, minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 8, paddingRight: 16, paddingVertical: 9, backgroundColor: pressed ? c.hover : 'transparent' })}
            >
              <View style={{ flex: 1, minWidth: 0 }}>
                <T size={15} lh={20} weight={folder ? 600 : 500} numberOfLines={2}>
                  {n.deck.title}
                </T>
                <T size={12} lh={17} tone="fg3" numberOfLines={1}>
                  {`${n.cards.toLocaleString()} ${n.cards === 1 ? 'card' : 'cards'}${folder ? ` · ${n.children.length} ${n.children.length === 1 ? 'deck' : 'decks'}` : ''}${downloads[n.deck.id] ? ' · downloaded' : ''}`}
                </T>
              </View>
              <View style={{ flexDirection: 'row' }}>
                {COLS.map(({ key, label }) => (
                  <T key={key} size={13} mono align="right" accessibilityLabel={`${n.due[key]} ${label}`} color={n.due[key] ? color[key] : c.fg4} style={{ width: col }}>
                    {n.due[key]}
                  </T>
                ))}
              </View>
            </Pressable>
          </View>
        );
      })}
    </Card>
  );
}
