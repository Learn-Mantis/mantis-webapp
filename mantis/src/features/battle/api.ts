import { supabase } from '@/lib/supabase';

/** The parts of the battle API that Home, Profile and Leaderboard use. */

export interface BattleProfile {
  username: string;
  avatar_key: string;
  rating: number;
  highest_rating: number;
  games: number;
  wins: number;
  losses: number;
  current_streak: number;
  rank_key: string;
  is_guest: boolean;
  merge_secret: string | null;
}

export interface MyStats {
  answered_total: number;
  correct_total: number;
  answered_today: number;
  day_streak: number;
}

export interface LeaderRow {
  position: number;
  username: string;
  rating: number;
  rank_key: string;
  value: number;
  me: boolean;
}

export interface Leaderboard {
  period: 'all' | 'week';
  rows: LeaderRow[];
  me: LeaderRow | null;
}

async function call<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw new Error(error.message);
  return data as T;
}

export const battleApi = {
  ensureProfile: () => call<BattleProfile>('ensure_battle_profile'),
  myStats: () => call<MyStats>('my_stats'),
  leaderboard: (period: 'all' | 'week', limit = 50) => call<Leaderboard>('leaderboard', { p_period: period, p_limit: limit }),
};
