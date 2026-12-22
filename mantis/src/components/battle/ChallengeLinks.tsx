import * as Clipboard from 'expo-clipboard';
import { Copy, Link2, Lock, MessageCircle, Share2 } from 'lucide-react-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Linking, Platform, Share, View } from 'react-native';
import { Button, IconButton } from '@/components/ui/controls';
import { Avatar, Card, ListRow } from '@/components/ui/surfaces';
import { T } from '@/components/ui/Text';
import { useToast } from '@/components/ui/toast';
import { battleApi, BattleApiError, challengeUrl, type ChallengeLink } from '@/features/battle/api';
import { useTheme } from '@/lib/theme';

function timeLeft(iso: string | null, now: number): string {
  if (!iso) return 'one use';
  const ms = Date.parse(iso) - now;
  const h = Math.floor(ms / 3_600_000);
  return h >= 1 ? `expires in ${h}h` : `expires in ${Math.max(1, Math.floor(ms / 60_000))}m`;
}

/**
 * Host's share panel. Each link is single-use, so the panel always offers one
 * unplayed link and makes a fresh one once a friend has used it.
 */
export function ChallengeLinks({ battleId, expiresAt, rated, questionCount }: { battleId: string; expiresAt: string | null; rated: boolean; questionCount: number | null }) {
  const { c } = useTheme();
  const toast = useToast();
  const [links, setLinks] = useState<ChallengeLink[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const autoCreated = useRef(false);

  const load = useCallback(async (): Promise<ChallengeLink[] | null> => {
    try {
      const l = await battleApi.listLinks(battleId);
      setLinks(l);
      return l;
    } catch {
      return null;
    } finally {
      setNow(Date.now());
    }
  }, [battleId]);

  const create = useCallback(async () => {
    setBusy(true);
    try {
      await battleApi.createLinks(battleId, 1);
      await load();
    } catch (e) {
      toast(e instanceof BattleApiError ? e.message : 'Could not create a link', 'error');
    } finally {
      setBusy(false);
    }
  }, [battleId, load, toast]);

  // Make sure there is always one unplayed link ready to send.
  useEffect(() => {
    const first = setTimeout(async () => {
      const l = await load();
      if (!l || autoCreated.current || l.some((x) => !x.claimed) || l.length >= 20) return;
      autoCreated.current = true;
      create();
    }, 0);
    const id = setInterval(load, 15000);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, [load, create]);

  const expired = Boolean(expiresAt && Date.parse(expiresAt) <= now);
  const current = links?.find((l) => !l.claimed) ?? null;
  const url = current ? challengeUrl(current.token) : '';
  const played = links?.filter((l) => l.claimed) ?? [];
  const text = `Can you beat my score on Mantis? ${rated ? 'Ranked' : 'Friendly'} challenge. This link works once: ${url}`;

  async function copy() {
    if (!url) return;
    await Clipboard.setStringAsync(url);
    toast('Link copied');
  }

  return (
    <View style={{ gap: 12 }}>
      <T size={15} tone="fg3" align="center">
        {`They play the same ${questionCount ? `${questionCount} ` : ''}questions. Their score is compared with yours.`}
      </T>
      {!expired && (
        <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Link2 size={18} strokeWidth={1.75} color={c.fg3} />
          <T size={14} mono numberOfLines={1} style={{ flex: 1 }}>
            {url ? url.replace(/^https?:\/\//, '') : 'Creating link…'}
          </T>
          <IconButton label="Copy link" size={36} onPress={copy}>
            <Copy size={18} strokeWidth={1.75} color={c.fg2} />
          </IconButton>
        </Card>
      )}
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
        <Lock size={14} strokeWidth={1.75} color={c.fg3} />
        <T size={13} tone="fg3">
          {expired ? 'This challenge has expired' : `Plays once · ${timeLeft(expiresAt, now)} · ${rated ? 'Ranked' : 'Friendly'}`}
        </T>
      </View>
      {!expired && (
        <View style={{ gap: 8 }}>
          <Button
            size="lg"
            fullWidth
            disabled={!url}
            icon={<MessageCircle size={20} strokeWidth={1.75} color={url ? c.onAction : c.fg4} />}
            onPress={() => Linking.openURL(`https://wa.me/?text=${encodeURIComponent(text)}`)}
          >
            Share on WhatsApp
          </Button>
          {Platform.OS === 'web' ? (
            <Button variant="secondary" fullWidth disabled={!url} onPress={copy}>
              Copy link
            </Button>
          ) : (
            <Button variant="secondary" fullWidth disabled={!url} icon={<Share2 size={18} strokeWidth={1.75} color={c.fg} />} onPress={() => Share.share({ message: text })}>
              Share another way
            </Button>
          )}
          {played.length > 0 && !current && (
            <Button variant="ghost" fullWidth loading={busy} onPress={create}>
              New link for another friend
            </Button>
          )}
        </View>
      )}
      {played.length > 0 && (
        <Card flush>
          {played.map((l, i) => (
            <ListRow
              key={l.token}
              divider={i < played.length - 1}
              leading={<Avatar name={l.player?.username ?? '?'} size={32} />}
              title={l.player?.username ?? 'Someone'}
              subtitle={!l.finished ? 'Playing…' : l.outcome === 'win' ? 'Beat you' : l.outcome === 'loss' ? 'You won' : 'Draw'}
              trailing={
                <T size={15} mono>
                  {l.finished ? l.score : '…'}
                </T>
              }
            />
          ))}
        </Card>
      )}
    </View>
  );
}
