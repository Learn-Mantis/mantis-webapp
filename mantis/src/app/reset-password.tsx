import { useRouter } from 'expo-router';
import { CircleCheck, Link2Off } from 'lucide-react-native';
import { useState } from 'react';
import { Button } from '@/components/ui/controls';
import { PasswordField } from '@/components/ui/Field';
import { Page, TopBar } from '@/components/ui/Page';
import { EmptyState } from '@/components/ui/surfaces';
import { T } from '@/components/ui/Text';
import { useToast } from '@/components/ui/toast';
import { useSession } from '@/features/auth/session';
import { supabase } from '@/lib/supabase';
import { useTheme } from '@/lib/theme';

/** Reached from the reset email, whose link signs the person in. */
export default function ResetPassword() {
  const { c } = useTheme();
  const router = useRouter();
  const toast = useToast();
  const { user, loading: authLoading } = useSession();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);

  async function save() {
    if (password.length < 8) return toast('Password needs at least 8 characters', 'error');
    if (password !== confirm) return toast('Passwords don’t match', 'error');
    setLoading(true);
    const { error } = await supabase.auth.updateUser({ password });
    setLoading(false);
    if (error) return toast(error.message, 'error');
    setDone(true);
  }

  if (done || (!authLoading && !user)) {
    return (
      <Page focus narrow>
        {done ? (
          <EmptyState
            icon={<CircleCheck size={24} strokeWidth={1.75} color={c.fg3} />}
            title="Password updated"
            body="Use your new password next time you log in."
            action={<Button onPress={() => router.replace('/')}>Continue</Button>}
          />
        ) : (
          <EmptyState
            icon={<Link2Off size={24} strokeWidth={1.75} color={c.fg3} />}
            title="This reset link has expired"
            body="Ask for a new one from the log in screen."
            action={<Button onPress={() => router.replace('/login')}>Go to log in</Button>}
          />
        )}
      </Page>
    );
  }
  return (
    <Page focus narrow>
      <TopBar onBack={() => router.replace('/')} />
      <T size={26} lh={32} weight={600} tracking={-0.5}>
        Set a new password
      </T>
      <PasswordField label="New password" autoComplete="new-password" hint="At least 8 characters" value={password} onChangeText={setPassword} />
      <PasswordField label="Confirm password" autoComplete="new-password" value={confirm} onChangeText={setConfirm} onSubmitEditing={save} />
      <Button size="lg" fullWidth loading={loading} onPress={save}>
        Save password
      </Button>
    </Page>
  );
}
