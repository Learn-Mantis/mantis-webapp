import { router, useFocusEffect } from 'expo-router';
import { ensurePlayer } from '@/features/auth/guest';
import {
  AtSign,
  BarChart3,
  BookOpen,
  Building2,
  CalendarDays,
  Flame,
  GraduationCap,
  KeyRound,
  Mail,
  MapPin,
  Moon,
  Phone,
  Settings2,
  ShieldCheck,
  Sun,
  Target,
  Trophy,
  User as UserIcon,
} from 'lucide-react-native';
import { useCallback, useState } from 'react';
import { View } from 'react-native';
import { RankBadge } from '@/components/RankBadge';
import { Button, SegmentedControl } from '@/components/ui/controls';
import { ChoiceCard, PasswordField, TextField } from '@/components/ui/Field';
import { Page, TopBar } from '@/components/ui/Page';
import { Sheet } from '@/components/ui/Sheet';
import { Avatar, Card, EmptyState, H2, ListRow, StatTile } from '@/components/ui/surfaces';
import { T } from '@/components/ui/Text';
import { useToast } from '@/components/ui/toast';
import { useSession } from '@/features/auth/session';
import { battleApi, type BattleProfile, type MyStats } from '@/features/battle/api';
import { useFlashcards } from '@/features/flashcards/store';
import { confirm } from '@/lib/confirm';
import { INDIAN_STATES } from '@/lib/config/geo';
import { supabase } from '@/lib/supabase';
import { useTheme } from '@/lib/theme';

const BATCHES = ['1st year', '2nd year', '3rd year', 'Final year', 'Internship', 'Post internship'];
const EXAMS = ['NEET-PG', 'INI-CET', 'Both'];
const USERNAME_RE = /^[a-z0-9_]{3,20}$/;

type Field = 'full_name' | 'phone' | 'college' | 'state' | 'batch' | 'exam' | 'exam_year' | 'daily_goal' | 'username' | 'password';
interface Meta {
  full_name?: string;
  phone?: string;
  college?: string;
  state?: string;
  batch?: string;
  exam?: string;
  exam_year?: string;
  daily_goal?: number;
}
const TITLES: Record<Field, string> = {
  full_name: 'Name',
  phone: 'Phone',
  college: 'Medical college',
  state: 'State',
  batch: 'Year',
  exam: 'Preparing for',
  exam_year: 'Exam year',
  daily_goal: 'Daily question goal',
  username: 'Username',
  password: 'Change password',
};
const likeExact = (s: string) => s.replace(/[\\%_]/g, (m) => `\\${m}`);

function Appearance() {
  const { c, theme, setTheme } = useTheme();
  return (
    <SegmentedControl
      value={theme}
      onChange={setTheme}
      options={[
        { value: 'light', label: 'Light', icon: <Sun size={16} strokeWidth={1.75} color={c.fg2} /> },
        { value: 'dark', label: 'Dark', icon: <Moon size={16} strokeWidth={1.75} color={c.fg2} /> },
      ]}
    />
  );
}

export default function AccountScreen() {
  const { c } = useTheme();
  const toast = useToast();
  const { user, isGuest, signOut } = useSession();
  const [profile, setProfile] = useState<BattleProfile | null>(null);
  const { stats: s, plan } = useFlashcards();
  const [quiz, setQuiz] = useState<MyStats | null>(null);
  // Follows the account: updateUser() refreshes it everywhere at once.
  const meta = (user?.user_metadata ?? {}) as Meta;
  const signedIn = Boolean(user || isGuest);
  const [editing, setEditing] = useState<Field | null>(null);
  const [draft, setDraft] = useState('');
  const [draft2, setDraft2] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useFocusEffect(
    useCallback(() => {
      if (!signedIn) return;
      ensurePlayer().then(setProfile).catch(() => {});
      battleApi.myStats().then(setQuiz).catch(() => {});
    }, [signedIn]),
  );

  const icon = (I: typeof UserIcon) => <I size={18} strokeWidth={1.75} color={c.fg2} />;

  function open(field: Field) {
    setError(null);
    setDraft2('');
    setDraft(field === 'username' ? (profile?.username ?? '') : field === 'password' ? '' : String(meta[field as keyof Meta] ?? (field === 'daily_goal' ? 50 : '')));
    setEditing(field);
  }

  async function save(value = draft) {
    if (!editing || !user) return;
    setSaving(true);
    setError(null);
    try {
      if (editing === 'password') {
        if (value.length < 8) throw new Error('Password needs at least 8 characters');
        if (value !== draft2) throw new Error('Passwords don’t match');
        const { error: e } = await supabase.auth.updateUser({ password: value });
        if (e) throw e;
        toast('Password changed');
      } else if (editing === 'username') {
        const name = value.trim().toLowerCase();
        if (!USERNAME_RE.test(name)) throw new Error('3–20 characters: letters, numbers and underscores');
        if (name !== profile?.username) {
          const { data: taken } = await supabase.from('battle_profiles').select('user_id').ilike('battle_username', likeExact(name)).neq('user_id', user.id).limit(1);
          if (taken?.length) throw new Error('That username is taken');
          const { error: e } = await supabase.from('battle_profiles').update({ battle_username: name }).eq('user_id', user.id);
          if (e) throw e;
          setProfile((p) => (p ? { ...p, username: name } : p));
        }
      } else {
        const v = editing === 'daily_goal' ? Number(value) : value.trim();
        if (editing === 'phone' && String(v).replace(/\D/g, '').length < 10) throw new Error('Enter a valid phone number');
        if (editing === 'full_name' && String(v).length < 2) throw new Error('Enter your name');
        const { error: e } = await supabase.auth.updateUser({ data: { [editing]: v, ...(editing === 'full_name' ? { name: v } : {}) } });
        if (e) throw e;
        if (editing === 'full_name' || editing === 'college' || editing === 'state') {
          await supabase.from('profiles').update({ [editing]: v }).eq('id', user.id);
        }
      }
      setEditing(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save');
    } finally {
      setSaving(false);
    }
  }

  const studyRows = (
    <Card flush>
      <ListRow
        icon={icon(Target)}
        title="Flashcard goals & reminders"
        subtitle={`${plan.target} ${plan.unit} a day · ${plan.days.filter(Boolean).length} days a week`}
        chevron
        divider
        onPress={() => router.push('/goals')}
      />
      <ListRow icon={icon(BarChart3)} title="Statistics" subtitle="Streak, XP, retention, forecast" chevron divider onPress={() => router.push('/stats')} />
      <ListRow icon={icon(Settings2)} title="Study options" subtitle="Daily limits, steps, intervals" chevron divider onPress={() => router.push('/flashcard-settings')} />
      <ListRow icon={icon(Trophy)} title="Leaderboard" chevron onPress={() => router.push('/leaderboard')} />
    </Card>
  );

  if (!user) {
    return (
      <Page>
        <TopBar large title="Profile" />
        <Card>
          <EmptyState
            icon={<UserIcon size={24} strokeWidth={1.75} color={c.fg3} />}
            title={isGuest ? 'You’re studying as a guest' : 'Your profile lives here'}
            body={isGuest ? 'Sign up to keep your flashcard progress, rating and battles. Your guest progress comes with you.' : 'Log in to see your rating, streak and settings.'}
            action={
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <Button onPress={() => router.push('/signup')}>Sign up</Button>
                <Button variant="secondary" onPress={() => router.push('/login')}>
                  Log in
                </Button>
              </View>
            }
          />
        </Card>
        <H2>Study</H2>
        {studyRows}
        <H2>Appearance</H2>
        <Appearance />
      </Page>
    );
  }

  const streak = Math.max(s?.streak ?? 0, quiz?.day_streak ?? 0);
  const fmt = (n?: number) => (n == null ? '–' : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : n);
  const choiceField = editing === 'batch' || editing === 'exam' || editing === 'state' || editing === 'exam_year' || editing === 'daily_goal';
  const choices =
    editing === 'batch' ? BATCHES : editing === 'exam' ? EXAMS : editing === 'state' ? [...INDIAN_STATES] : editing === 'exam_year' ? [0, 1, 2, 3].map((n) => String(new Date().getFullYear() + n)) : editing === 'daily_goal' ? ['25', '50', '100'] : [];

  return (
    <Page>
      <TopBar large title="Profile" />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
        <Avatar name={profile?.username ?? meta.full_name ?? 'You'} size={56} />
        <View style={{ flex: 1, gap: 2 }}>
          <T size={17} weight={600} numberOfLines={1}>
            {profile?.username ?? '…'}
          </T>
          {profile && <RankBadge rating={profile.rating} showRating />}
        </View>
      </View>

      <View style={{ flexDirection: 'row', gap: 10 }}>
        <StatTile icon={<Flame size={16} strokeWidth={1.75} color={c.fg3} />} label="Streak" value={s ? streak : '–'} unit={streak === 1 ? 'day' : 'days'} />
        <StatTile label="Reviews" value={fmt(s?.total_reviews)} />
      </View>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <StatTile label="Questions" value={fmt(quiz?.answered_total)} />
        <StatTile label="Accuracy" value={quiz?.answered_total ? Math.round((quiz.correct_total / quiz.answered_total) * 100) : '–'} unit={quiz?.answered_total ? '%' : undefined} />
      </View>

      <H2>Appearance</H2>
      <Appearance />

      <H2>Study</H2>
      {studyRows}
      <Card flush>
        <ListRow icon={icon(Target)} title="Daily question goal" trailing={<T size={14} tone="fg3">{`${meta.daily_goal ?? 50} Qs`}</T>} chevron divider onPress={() => open('daily_goal')} />
        <ListRow icon={icon(BookOpen)} title="Preparing for" trailing={<T size={14} tone="fg3">{meta.exam ?? 'Add'}</T>} chevron divider onPress={() => open('exam')} />
        <ListRow icon={icon(CalendarDays)} title="Exam year" trailing={<T size={14} tone="fg3">{meta.exam_year ?? 'Add'}</T>} chevron onPress={() => open('exam_year')} />
      </Card>

      <H2>About you</H2>
      <Card flush>
        <ListRow icon={icon(UserIcon)} title="Name" subtitle={meta.full_name || 'Add your name'} chevron divider onPress={() => open('full_name')} />
        <ListRow icon={icon(Phone)} title="Phone" subtitle={meta.phone || 'Add your phone'} chevron divider onPress={() => open('phone')} />
        <ListRow icon={icon(Building2)} title="Medical college" subtitle={meta.college || 'Add your college'} chevron divider onPress={() => open('college')} />
        <ListRow icon={icon(MapPin)} title="State" subtitle={meta.state || 'Add your state'} chevron divider onPress={() => open('state')} />
        <ListRow icon={icon(GraduationCap)} title="Year" subtitle={meta.batch || 'Add your year'} chevron onPress={() => open('batch')} />
      </Card>
      <T size={13} tone="fg3" style={{ marginTop: -4 }}>
        Private. Only you can see these.
      </T>

      <H2>Account</H2>
      <Card flush>
        <ListRow icon={icon(AtSign)} title="Username" subtitle={profile?.username} chevron divider onPress={() => open('username')} />
        <ListRow icon={icon(Mail)} title="Email" subtitle={user.email} divider />
        <ListRow icon={icon(KeyRound)} title="Change password" chevron divider onPress={() => open('password')} />
        <ListRow icon={icon(ShieldCheck)} title="Privacy" subtitle="Others only see your username" />
      </Card>

      <Button variant="ghost" fullWidth onPress={async () => {
          if (!(await confirm('Log out?', 'Your progress is saved to your account.', 'Log out'))) return;
          await signOut();
          router.navigate('/');
        }}>
        Log out
      </Button>

      <Sheet
        open={editing !== null}
        onClose={() => !saving && setEditing(null)}
        title={editing ? TITLES[editing] : ''}
        footer={
          !choiceField && (
            <Button size="lg" fullWidth loading={saving} onPress={() => save()}>
              Save
            </Button>
          )
        }
      >
        {editing === 'password' ? (
          <>
            <PasswordField label="New password" hint="At least 8 characters" value={draft} onChangeText={setDraft} />
            <PasswordField label="Confirm password" value={draft2} onChangeText={setDraft2} error={error} />
          </>
        ) : choiceField ? (
          <View style={{ gap: 8 }}>
            {choices.map((ch) => (
              <ChoiceCard key={ch} title={editing === 'daily_goal' ? `${ch} questions` : ch} disabled={saving} selected={draft === ch} onPress={() => save(ch)} />
            ))}
            {error && (
              <T size={13} tone="onIncorrect">
                {error}
              </T>
            )}
          </View>
        ) : editing ? (
          <TextField
            label={TITLES[editing]}
            autoFocus
            keyboardType={editing === 'phone' ? 'phone-pad' : 'default'}
            autoCapitalize={editing === 'username' ? 'none' : 'sentences'}
            leading={editing === 'username' ? <AtSign size={18} strokeWidth={1.75} color={c.fg3} /> : undefined}
            value={draft}
            onChangeText={(v) => setDraft(editing === 'username' ? v.toLowerCase().replace(/\s+/g, '_') : v)}
            hint={editing === 'username' ? 'Shown in battles and leaderboards instead of your name.' : undefined}
            error={error}
          />
        ) : null}
      </Sheet>
    </Page>
  );
}
