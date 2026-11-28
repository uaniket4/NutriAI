export const palette = {
  forest: '#14251F',
  ivory: '#F3F0E7',
  sage: '#B8D9AC',
  amber: '#E6A66B',
  white: '#FFFFFF',
  text: '#203027',
  muted: '#7A877E',
  line: '#E5E8E1',
  paleSage: '#E8F0E4',
  paleAmber: '#F8EDE1',
  danger: '#B84D45',
} as const;

export const themes = {
  light: {
    background: palette.ivory,
    surface: palette.white,
    text: palette.text,
    muted: palette.muted,
    border: palette.line,
    accent: palette.forest,
    accentSoft: palette.paleSage,
    secondary: palette.amber,
    track: '#E8EAE5',
    tab: '#F3F0E7',
  },
  dark: {
    background: '#101A16',
    surface: '#1A2821',
    text: '#F3F0E7',
    muted: '#A5B1A8',
    border: '#304138',
    accent: palette.sage,
    accentSoft: '#283A30',
    secondary: palette.amber,
    track: '#34443A',
    tab: '#14211B',
  },
} as const;

export type ThemeMode = keyof typeof themes;
export type ThemeColors = (typeof themes)[ThemeMode];
