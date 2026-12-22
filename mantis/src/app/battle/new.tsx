import { useLocalSearchParams } from 'expo-router';
import { useMemo } from 'react';
import { SetupFlow, type SetupPreset } from '@/components/battle/SetupFlow';
import { BATTLE_MODES, type BattleModeKey } from '@/lib/config/battle-modes';
import { BATTLE_CATEGORIES } from '@/lib/config/subjects';

/** ?again=1&mode=&cat=&rated= jumps straight into matchmaking. */
export default function NewBattle() {
  const { again, mode, cat, rated } = useLocalSearchParams<{ again?: string; mode?: string; cat?: string; rated?: string }>();
  const preset = useMemo<SetupPreset | undefined>(
    () =>
      again && mode && mode in BATTLE_MODES && cat && BATTLE_CATEGORIES.some((x) => x.id === cat)
        ? { mode: mode as BattleModeKey, categoryId: cat, rated: rated === '1' }
        : undefined,
    [again, mode, cat, rated],
  );
  return <SetupFlow preset={preset} />;
}
