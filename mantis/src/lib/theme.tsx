import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { Platform } from 'react-native';

/**
 * Mantis design tokens, ported 1:1 from the web app's globals.css.
 * Light is the default; dark only when the person chose it.
 */

const palette = {
  ink: '#1a1c24',
  antenna: '#ffd85c',
  green50: '#edf5e3',
  green100: '#dcedc8',
  green300: '#acd53e',
  green400: '#80c538',
  green500: '#5eb03a',
  green600: '#3f9438',
  green700: '#267333',
  green800: '#1e5c29',
  green900: '#16441f',
  stone0: '#ffffff',
  stone25: '#fbfaf7',
  stone50: '#f7f6f2',
  stone100: '#f0eee9',
  stone150: '#e9e7e1',
  stone200: '#e2dfd8',
  stone300: '#d1cec6',
  stone400: '#a9a7a0',
  char950: '#14161c',
  char900: '#1a1c24',
  char850: '#20222b',
  char800: '#262933',
  char750: '#2d303b',
  char600: '#474a56',
  char500: '#636673',
  char400: '#8a8d98',
  char300: '#b3b5bd',
  char200: '#d7d8dd',
  char100: '#ecedef',
  clay50: '#fbf0eb',
  clay300: '#e0a893',
  clay500: '#c2674c',
  clay600: '#a8513a',
  honey50: '#fff8e1',
  honey700: '#8a6400',
  slate50: '#eef2f5',
  slate700: '#34505f',
};

export interface Colors {
  app: string;
  sunken: string;
  surface: string;
  surface2: string;
  hover: string;
  pressed: string;
  inverse: string;
  onInverse: string;
  scrim: string;
  line: string;
  line2: string;
  line3: string;
  focus: string;
  fg: string;
  fg2: string;
  fg3: string;
  fg4: string;
  link: string;
  action: string;
  actionPressed: string;
  onAction: string;
  actionSoft: string;
  onActionSoft: string;
  accent: string;
  track: string;
  highlight: string;
  highlightSoft: string;
  onHighlight: string;
  correct: string;
  correctLine: string;
  onCorrect: string;
  correctSolid: string;
  incorrect: string;
  incorrectLine: string;
  onIncorrect: string;
  incorrectSolid: string;
  info: string;
  onInfo: string;
  skeleton: string;
}

export const LIGHT: Colors = {
  app: palette.stone50,
  sunken: palette.stone100,
  surface: palette.stone0,
  surface2: palette.stone25,
  hover: palette.stone100,
  pressed: palette.stone150,
  inverse: palette.ink,
  onInverse: '#ffffff',
  scrim: 'rgba(26, 28, 36, 0.32)',
  line: palette.stone150,
  line2: palette.stone200,
  line3: palette.stone300,
  focus: palette.green600,
  fg: palette.ink,
  fg2: '#4a4c53',
  fg3: '#6e6f72',
  fg4: palette.stone400,
  link: palette.green700,
  action: palette.green700,
  actionPressed: palette.green900,
  onAction: '#ffffff',
  actionSoft: palette.green50,
  onActionSoft: palette.green800,
  accent: palette.green500,
  track: palette.stone150,
  highlight: palette.antenna,
  highlightSoft: palette.honey50,
  onHighlight: palette.honey700,
  correct: palette.green50,
  correctLine: '#9fcb6f',
  onCorrect: palette.green700,
  correctSolid: palette.green600,
  incorrect: palette.clay50,
  incorrectLine: palette.clay300,
  onIncorrect: palette.clay600,
  incorrectSolid: palette.clay500,
  info: palette.slate50,
  onInfo: palette.slate700,
  skeleton: palette.stone100,
};

export const DARK: Colors = {
  app: palette.char900,
  sunken: palette.char950,
  surface: palette.char850,
  surface2: palette.char800,
  hover: palette.char800,
  pressed: palette.char750,
  inverse: palette.char100,
  onInverse: palette.ink,
  scrim: 'rgba(8, 9, 12, 0.6)',
  line: palette.char800,
  line2: palette.char750,
  line3: palette.char600,
  focus: palette.green400,
  fg: palette.char100,
  fg2: palette.char300,
  fg3: palette.char400,
  fg4: palette.char500,
  link: palette.green300,
  action: palette.green400,
  actionPressed: palette.green500,
  onAction: palette.ink,
  actionSoft: 'rgba(128, 197, 56, 0.12)',
  onActionSoft: '#a9d872',
  accent: palette.green400,
  track: palette.char750,
  highlight: palette.antenna,
  highlightSoft: 'rgba(255, 216, 92, 0.1)',
  onHighlight: '#f2cf62',
  correct: 'rgba(128, 197, 56, 0.1)',
  correctLine: 'rgba(128, 197, 56, 0.45)',
  onCorrect: '#a9d872',
  correctSolid: palette.green400,
  incorrect: 'rgba(224, 168, 147, 0.09)',
  incorrectLine: 'rgba(224, 168, 147, 0.42)',
  onIncorrect: '#e8a994',
  incorrectSolid: '#d9876e',
  info: 'rgba(124, 156, 180, 0.12)',
  onInfo: '#a9c1d3',
  skeleton: palette.char800,
};

/** Font families per weight (custom fonts need one family per weight on Android). */
export const FONTS = {
  400: 'Geist_400Regular',
  500: 'Geist_500Medium',
  600: 'Geist_600SemiBold',
  mono: 'GeistMono_500Medium',
} as const;

export const ANTENNA = palette.antenna;

type Theme = 'light' | 'dark';
interface ThemeValue {
  theme: Theme;
  c: Colors;
  setTheme: (t: Theme) => void;
}

const ThemeContext = createContext<ThemeValue | null>(null);
const STORAGE_KEY = 'mantis-theme-v2';

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<Theme>('light');

  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY).then((v) => v === 'dark' && setThemeState('dark'));
  }, []);

  // The browser's own parts (scrollbars, overscroll, title bar) follow along.
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const c = theme === 'dark' ? DARK : LIGHT;
    document.documentElement.style.colorScheme = theme;
    document.body.style.backgroundColor = c.app;
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', c.app);
  }, [theme]);

  const setTheme = useCallback((t: Theme) => {
    setThemeState(t);
    AsyncStorage.setItem(STORAGE_KEY, t).catch(() => {});
  }, []);

  return (
    <ThemeContext.Provider value={{ theme, c: theme === 'dark' ? DARK : LIGHT, setTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used within ThemeProvider');
  return ctx;
}
