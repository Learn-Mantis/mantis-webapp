import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { AtSign, MailCheck } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { GoogleButton } from '@/components/GoogleButton';
import { Button, Chip } from '@/components/ui/controls';
import { PasswordField, TextField } from '@/components/ui/Field';
import { Page, TopBar } from '@/components/ui/Page';
import { EmptyState, ProgressBar } from '@/components/ui/surfaces';
import { T } from '@/components/ui/Text';
import { useToast } from '@/components/ui/toast';
import { useSession } from '@/features/auth/session';
import { safeNext } from '@/lib/site';
import { supabase } from '@/lib/supabase';
import { useTheme } from '@/lib/theme';

const USERNAME_RE = /^[a-z0-9_]{3,20}$/;
const WORDS_A = ['quiet', 'night_shift', 'calm', 'steady', 'swift', 'sharp', 'late', 'early'];
const WORDS_B = ['scalpel', 'synapse', 'vagus', 'retina', 'pulse', 'cortex', 'suture', 'atrium'];

function suggestions(seed: string): string[] {
  const base = seed.toLowerCase().replace(/[^a-z]/g, '').slice(0, 8);
  let h = 0;
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) | 0;
  const pick = (arr: string[], n: number) => arr[Math.abs(h + n) % arr.length];
  return [
    `${pick(WORDS_A, 1)}_${pick(WORDS_B, 2)}`,
    base.length >= 3 ? `${base}_${pick(WORDS_B, 3)}` : `${pick(WORDS_A, 4)}_${pick(WORDS_B, 5)}`,
    `${pick(WORDS_B, 6)}_${(Math.abs(h) % 90) + 10}`,
  ];
}

const likeExact = (s: string) => s.replace(/[\\%_]/g, (m) => `\\${m}`);

export default function SignupScreen() {
  const { c } = useTheme();
  const router = useRouter();
  const { next: after } = useLocalSearchParams<{ next?: string }>();
  const toast = useToast();
  const { signUp } = useSession();
  const [step, setStep] = useState<0 | 1 | 'sent'>(0);
  const [loading, setLoading] = useState(false);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [username, setUsername] = useState('');
  const [usernameError, setUsernameError] = useState<string | null>(null);
  const ideas = useMemo(() => suggestions(fullName || email || 'mantis'), [fullName, email]);

  function next() {
    if (fullName.trim().length < 2) return toast('Enter your name', 'error');
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return toast('Enter a valid email', 'error');
    if (phone.replace(/\D/g, '').length < 10) return toast('Enter a valid phone number', 'error');
    if (password.length < 8) return toast('Password needs at least 8 characters', 'error');
    if (!username) setUsername(ideas[0]);
    setStep(1);
  }

  async function finish() {
    const name = username.trim().toLowerCase();
    if (!USERNAME_RE.test(name)) return setUsernameError('3–20 characters: letters, numbers and underscores');
    setLoading(true);
    try {
      const { data: taken } = await supabase.from('battle_profiles').select('user_id').ilike('battle_username', likeExact(name)).limit(1);
      if (taken?.length) {
        setUsernameError('That username is taken. Try another.');
        return;
      }
      const { needsConfirmation } = await signUp(email, password, {
        full_name: fullName.trim(),
        name: fullName.trim(),
        phone: phone.trim(),
        battle_username: name,
      });
      if (needsConfirmation) setStep('sent');
      else router.dismissTo(safeNext(after) as Href);
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not sign up', 'error');
    } finally {
      setLoading(false);
    }
  }

  if (step === 'sent') {
    return (
      <Page focus narrow>
        <EmptyState
          icon={<MailCheck size={24} strokeWidth={1.75} color={c.fg3} />}
          title="Check your email"
          body={`We sent a confirmation link to ${email.trim()}. Open it, then log in here.`}
          action={
            <Button variant="secondary" onPress={() => router.replace('/login')}>
              Go to log in
            </Button>
          }
        />
      </Page>
    );
  }

  return (
    <Page focus narrow>
      <TopBar onBack={() => (step === 1 ? setStep(0) : router.canGoBack() ? router.back() : router.replace('/'))} title={`Step ${step === 0 ? 1 : 2} of 2`} />
      <ProgressBar progress={step === 0 ? 50 : 100} height={4} />
      <T size={26} lh={32} weight={600} tracking={-0.5} style={{ marginVertical: 8 }}>
        {step === 0 ? 'Create your account' : 'Pick a username'}
      </T>
      {step === 0 ? (
        <>
          <TextField label="Full name" autoComplete="name" value={fullName} onChangeText={setFullName} />
          <TextField label="Email" keyboardType="email-address" autoCapitalize="none" autoComplete="email" placeholder="you@example.com" value={email} onChangeText={setEmail} />
          <TextField label="Phone" keyboardType="phone-pad" autoComplete="tel" placeholder="+91" value={phone} onChangeText={setPhone} />
          <PasswordField label="Password" autoComplete="new-password" hint="At least 8 characters" value={password} onChangeText={setPassword} />
          <Button size="lg" fullWidth onPress={next}>
            Continue
          </Button>
          <GoogleButton />
          <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 6 }}>
            <T size={14} tone="fg3">
              Have an account?
            </T>
            <T size={14} weight={600} tone="link" onPress={() => router.replace('/login')}>
              Log in
            </T>
          </View>
        </>
      ) : (
        <>
          <TextField
            label="Username"
            autoCapitalize="none"
            leading={<AtSign size={18} strokeWidth={1.75} color={c.fg3} />}
            value={username}
            onChangeText={(v) => {
              setUsername(v.toLowerCase().replace(/\s+/g, '_'));
              setUsernameError(null);
            }}
            hint="Shown in battles and leaderboards instead of your name."
            error={usernameError}
          />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {ideas.map((i) => (
              <Chip key={i} active={username === i} onPress={() => setUsername(i)}>
                {i}
              </Chip>
            ))}
          </View>
          <T size={13} tone="fg3">
            You can add your college, exam and daily goal later in your profile.
          </T>
          <Button size="lg" fullWidth loading={loading} onPress={finish}>
            Create account
          </Button>
        </>
      )}
    </Page>
  );
}
