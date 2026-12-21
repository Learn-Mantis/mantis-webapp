import { Link, router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { Button } from '@/components/ui/controls';
import { PasswordField, TextField } from '@/components/ui/Field';
import { Logo, Page, TopBar } from '@/components/ui/Page';
import { T } from '@/components/ui/Text';
import { useToast } from '@/components/ui/toast';
import { useSession } from '@/features/auth/session';
import { supabase } from '@/lib/supabase';

export default function LoginScreen() {
  const toast = useToast();
  const { signIn } = useSession();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);

  async function submit() {
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return toast('Enter a valid email', 'error');
    if (!password) return toast('Enter your password', 'error');
    setLoading(true);
    try {
      await signIn(email, password);
      toast('Welcome back');
      router.replace('/');
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not log in', 'error');
    } finally {
      setLoading(false);
    }
  }

  async function reset() {
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return toast('Enter your email first', 'error');
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim());
    toast(error ? error.message : 'Check your email for a reset link', error ? 'error' : 'success');
  }

  return (
    <Page focus>
      <TopBar onBack={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
      <Logo size={28} />
      <T size={26} lh={32} weight={600} tracking={-0.5} style={{ marginVertical: 8 }}>
        Log in
      </T>
      <TextField label="Email" keyboardType="email-address" autoCapitalize="none" autoComplete="email" placeholder="you@example.com" value={email} onChangeText={setEmail} />
      <PasswordField label="Password" autoComplete="current-password" value={password} onChangeText={setPassword} onSubmitEditing={submit} />
      <Button size="lg" fullWidth loading={loading} onPress={submit}>
        Log in
      </Button>
      <Button variant="ghost" fullWidth onPress={reset}>
        Forgot password?
      </Button>
      <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 6 }}>
        <T size={14} tone="fg3">
          New to Mantis?
        </T>
        <Link href="/signup">
          <T size={14} weight={600} tone="link">
            Sign up
          </T>
        </Link>
      </View>
      <T size={13} tone="fg3" align="center">
        Your guest flashcard progress moves to your account when you log in.
      </T>
    </Page>
  );
}
