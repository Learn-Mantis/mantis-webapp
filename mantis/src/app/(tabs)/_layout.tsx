import { Tabs } from 'expo-router';
import { BookOpen, House, Layers, Swords, User, type LucideIcon } from 'lucide-react-native';
import { Pressable, View } from 'react-native';
import { useChrome } from '@/components/layout/chrome';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { T } from '@/components/ui/Text';
import { useTheme } from '@/lib/theme';

const ITEMS: Record<string, { label: string; icon: LucideIcon }> = {
  index: { label: 'Home', icon: House },
  qbank: { label: 'QBank', icon: BookOpen },
  battle: { label: 'Battle', icon: Swords },
  flashcards: { label: 'Cards', icon: Layers },
  account: { label: 'Me', icon: User },
};

/** Phone tab bar: 64px, pill behind the active icon (as on the web app). */
function TabBar({ state, navigateToTab }: { state: { index: number; routes: { key: string; name: string }[] }; navigateToTab: (routeKey: string) => void }) {
  const { c, theme } = useTheme();
  const insets = useSafeAreaInsets();
  const { tabBar } = useChrome();
  if (!tabBar) return null;
  return (
    <View style={{ borderTopWidth: 1, borderColor: c.line, backgroundColor: c.surface, paddingBottom: insets.bottom }}>
      <View style={{ height: 64, flexDirection: 'row', width: '100%', maxWidth: 560, alignSelf: 'center' }}>
        {state.routes.map((route, i) => {
          const item = ITEMS[route.name];
          if (!item) return null;
          const on = state.index === i;
          const Icon = item.icon;
          return (
            <Pressable
              key={route.key}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              onPress={() => navigateToTab(route.key)}
              style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 3 }}
            >
              {/* key: Android drops the rounding when this background changes in place. */}
              <View key={`${on}-${theme}`} style={{ height: 28, width: 52, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? c.actionSoft : 'transparent' }}>
                <Icon size={20} strokeWidth={on ? 2 : 1.75} color={on ? c.onActionSoft : c.fg3} />
              </View>
              <T size={11} lh={14} weight={on ? 600 : 500} tone={on ? 'fg' : 'fg3'}>
                {item.label}
              </T>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export default function TabsLayout() {
  const { c } = useTheme();
  return (
    <Tabs
      screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: c.app } }}
      tabBar={(props) => <TabBar state={props.state} navigateToTab={props.navigateToTab} />}
    >
      <Tabs.Screen name="index" />
      <Tabs.Screen name="qbank" />
      <Tabs.Screen name="battle" />
      <Tabs.Screen name="flashcards" />
      <Tabs.Screen name="account" />
    </Tabs>
  );
}
