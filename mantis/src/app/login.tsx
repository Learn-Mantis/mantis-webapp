import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { MailCheck } from 'lucide-react-native';
import { useState } from 'react';
import { GoogleButton } from '@/components/GoogleButton';
import { Button } from '@/components/ui/controls';
import { PasswordField, TextField } from '@/components/ui/Field';
import { Page, TopBar } from '@/components/ui/Page';
import { EmptyState } from '@/components/ui/surfaces';
import { T } from '@/components/ui/Text';
import { useToast } from '@/components/ui/toast';
import { useSession } from '@/features/auth/session';
import { safeNext, webUrl } from '@/lib/site';
import { supabase } from '@/lib/supabase';
import { useTheme } from '@/lib/theme';

const EMAIL_RE = /^\S+@\S+\.\S+$/;

export default function LoginScreen() {
  const { c } = useTheme();
  const router = useRouter();
  const toast = useToast();
  const { next } = useLocalSearchParams<{ next?: string }>();
  const { signIn, isGuest } = useSession();
  const [mode, setMode] = useState<'login' | 'forgot' | 'sent'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);

  async function submit() {
    if (loading) return;
    if (!EMAIL_RE.test(email.trim())) return toast('Enter a valid email', 'error');
    if (!password) return toast('Enter your password', 'error');
    setLoading(true);
    try {
      await signIn(email, password);
      router.dismissTo(safeNext(next) as Href);
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not log in', 'error');
    } finally {
      setLoading(false);
    }
  }

  async function forgot() {
    if (!EMAIL_RE.test(email.trim())) return toast('Enter your email address', 'error');
    setLoading(true);
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: `${webUrl()}/reset-password` });
    setLoading(false);
    if (error) return toast(error.message, 'error');
    setMode('sent');
  }

  const back = () => (mode !== 'login' ? setMode('login') : router.canGoBack() ? router.back() : router.replace('/'));

  return (
    <Page focus narrow>
      <TopBar onBack={back} />
      {mode === 'sent' ? (
        <EmptyState
          icon={<MailCheck size={24} strokeWidth={1.75} color={c.fg3} />}
          title="Check your email"
          body={`We sent a link to ${email.trim()}. Open it to set a new password.`}
          action={
            <Button variant="secondary" onPress={() => setMode('login')}>
              Back to log in
            </Button>
          }
        />
      ) : mode === 'forgot' ? (
        <>
          <T size={26} lh={32} weight={600} tracking={-0.5}>
            Reset password
          </T>
          <T size={15} tone="fg3" style={{ marginTop: -8 }}>
            We’ll email you a link to set a new one.
          </T>
          <TextField label="Email" keyboardType="email-address" autoCapitalize="none" autoComplete="email" value={email} onChangeText={setEmail} onSubmitEditing={forgot} />
          <Button size="lg" fullWidth loading={loading} onPress={forgot}>
            Send reset link
          </Button>
        </>
      ) : (
        <>
          <T size={26} lh={32} weight={600} tracking={-0.5}>
            Welcome back
          </T>
          <TextField label="Email" keyboardType="email-address" autoCapitalize="none" autoComplete="email" placeholder="you@example.com" value={email} onChangeText={setEmail} />
          <PasswordField label="Password" autoComplete="current-password" value={password} onChangeText={setPassword} onSubmitEditing={submit} />
          <T size={14} weight={500} tone="link" accessibilityRole="button" onPress={() => setMode('forgot')} style={{ alignSelf: 'flex-start' }}>
            Forgot password?
          </T>
          <Button size="lg" fullWidth loading={loading} onPress={submit}>
            Log in
          </Button>
          <GoogleButton />
          <T size={14} tone="fg3" align="center">
            New to Mantis?{' '}
            <T size={14} weight={600} tone="link" accessibilityRole="link" onPress={() => router.replace(next ? `/signup?next=${encodeURIComponent(next)}` : '/signup')}>
              Sign up
            </T>
          </T>
          {isGuest && (
            <T size={13} tone="fg3" align="center">
              Your guest progress moves to your account when you log in.
            </T>
          )}
        </>
      )}
    </Page>
  );
}
