import { Redirect } from 'expo-router';
import { ActivityIndicator, View } from 'react-native';
import { useSession } from '@/features/auth/session';
import { useTheme } from '@/lib/theme';

/** Google / email-confirmation return: supabase-js reads the session from the URL. */
export default function AuthCallback() {
  const { c } = useTheme();
  const { loading } = useSession();
  if (!loading) return <Redirect href="/" />;
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
      <ActivityIndicator color={c.fg3} />
    </View>
  );
}
