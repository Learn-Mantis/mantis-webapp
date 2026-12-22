import { router } from 'expo-router';
import { BookOpen } from 'lucide-react-native';
import { Button } from '@/components/ui/controls';
import { Page, TopBar } from '@/components/ui/Page';
import { Card, EmptyState } from '@/components/ui/surfaces';
import { useTheme } from '@/lib/theme';

export default function QBankScreen() {
  const { c } = useTheme();
  return (
    <Page>
      <TopBar large title="QBank" />
      <Card>
        <EmptyState
          icon={<BookOpen size={24} strokeWidth={1.75} color={c.fg3} />}
          title="Question bank is on its way"
          body="Subject-wise practice with explanations and bookmarks. Until then, battles use the same questions."
          action={<Button onPress={() => router.push('/battle/new')}>Practise in a battle</Button>}
        />
      </Card>
    </Page>
  );
}
