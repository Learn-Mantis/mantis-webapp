import { router, type Href } from 'expo-router';
import { BarChart3, BookOpen, House, Layers, Moon, Sun, Swords, Target, Trophy, User, type LucideIcon } from 'lucide-react-native';
import { Pressable, View } from 'react-native';
import { IconButton } from '@/components/ui/controls';
import { Logo } from '@/components/ui/Page';
import { Avatar } from '@/components/ui/surfaces';
import { T } from '@/components/ui/Text';
import { displayName, useSession } from '@/features/auth/session';
import { useTheme } from '@/lib/theme';

const ITEMS: { href: Href & string; label: string; icon: LucideIcon; also?: string[] }[] = [
  { href: '/', label: 'Home', icon: House },
  { href: '/qbank', label: 'QBank', icon: BookOpen },
  { href: '/battle', label: 'Battle', icon: Swords },
  { href: '/flashcards', label: 'Flashcards', icon: Layers, also: ['/deck', '/import', '/flashcard-settings'] },
  { href: '/goals', label: 'Goals', icon: Target },
  { href: '/stats', label: 'Statistics', icon: BarChart3 },
  { href: '/leaderboard', label: 'Leaderboard', icon: Trophy },
  { href: '/account', label: 'Profile', icon: User },
];

/** 248px desktop sidebar. */
export function Sidebar({ pathname }: { pathname: string }) {
  const { c, theme, setTheme } = useTheme();
  const { user, isGuest } = useSession();
  const name = displayName(user);
  return (
    <View style={{ width: 248, borderRightWidth: 1, borderColor: c.line, backgroundColor: c.surface2, paddingHorizontal: 14, paddingVertical: 20, gap: 4 }}>
      <Pressable accessibilityRole="link" onPress={() => router.navigate('/')} style={{ paddingHorizontal: 10, paddingTop: 4, paddingBottom: 20 }}>
        <Logo size={22} />
      </Pressable>
      {ITEMS.map(({ href, label, icon: Icon, also }) => {
        const on = href === '/' ? pathname === '/' : [href, ...(also ?? [])].some((p) => pathname.startsWith(p));
        return (
          <Pressable
            key={href}
            accessibilityRole="link"
            aria-current={on ? 'page' : undefined}
            onPress={() => router.navigate(href)}
            style={(s) => ({
              height: 40,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 12,
              borderRadius: 10,
              paddingHorizontal: 12,
              backgroundColor: on ? c.pressed : (s as { hovered?: boolean }).hovered ? c.hover : 'transparent',
            })}
          >
            <Icon size={20} strokeWidth={on ? 2 : 1.75} color={on ? c.fg : c.fg2} />
            <T size={14} weight={on ? 600 : 500} tone={on ? 'fg' : 'fg2'}>
              {label}
            </T>
          </Pressable>
        );
      })}
      <View style={{ flex: 1 }} />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, borderTopWidth: 1, borderColor: c.line, paddingTop: 12 }}>
        {user ? (
          <Pressable onPress={() => router.navigate('/account')} style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 10, padding: 6 }}>
            <Avatar name={name} size={32} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <T size={13} weight={500} numberOfLines={1}>
                {name}
              </T>
              <T size={12} tone="fg3" numberOfLines={1}>
                {user.email}
              </T>
            </View>
          </Pressable>
        ) : (
          <View style={{ flex: 1, flexDirection: 'row', flexWrap: 'wrap', columnGap: 12, paddingHorizontal: 6 }}>
            {isGuest && (
              <T size={12} tone="fg3" style={{ width: '100%' }}>
                Guest
              </T>
            )}
            <T size={14} weight={500} tone="link" accessibilityRole="link" onPress={() => router.push('/login')}>
              Log in
            </T>
            <T size={14} weight={500} tone="link" accessibilityRole="link" onPress={() => router.push('/signup')}>
              Sign up
            </T>
          </View>
        )}
        <IconButton label={theme === 'dark' ? 'Light mode' : 'Dark mode'} size={36} onPress={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>
          {theme === 'dark' ? <Sun size={18} strokeWidth={1.75} color={c.fg2} /> : <Moon size={18} strokeWidth={1.75} color={c.fg2} />}
        </IconButton>
      </View>
    </View>
  );
}
