import { useLocalSearchParams, useRouter } from 'expo-router';
import { BattleRun } from '@/components/battle/BattleRun';
import type { BattleState } from '@/features/battle/api';
import { useStartBattle } from '@/features/battle/use-start-battle';

/** One battle run. Reopening resumes it (the server keeps the clock). */
export default function PlayBattle() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const starter = useStartBattle();

  function playAgain(s: BattleState) {
    if (starter.busy) return;
    if (s.kind === 'bot' && s.bot?.bot_id) starter.startBot(s.bot.bot_id, s.mode, s.category_id);
    else if (s.kind === 'challenge') starter.startChallenge(s.mode, s.category_id, s.rated);
    else router.replace(`/battle/new?again=1&mode=${s.mode}&cat=${encodeURIComponent(s.category_id)}&rated=${s.rated ? 1 : 0}`);
  }

  // key: a new battle id must start a fresh run.
  return <BattleRun key={id} battleId={id} onExit={() => router.dismissTo('/battle')} onPlayAgain={playAgain} />;
}
