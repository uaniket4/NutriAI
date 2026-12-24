export const palette = {
  ink: '#050505',
  forest: '#1E2B12',
  lime: '#B1FC35',
  limeDeep: '#61C405',
  limePale: '#D3ED9F',
  olive: '#495F2C',
  gold: '#907216',
  paper: '#F2F5EC',
  ivory: '#F2F5EC',
  sage: '#D3ED9F',
  amber: '#907216',
  white: '#FFFFFF',
  text: '#1E2B12',
  muted: '#6B7A55',
  line: '#DEE6CB',
  paleSage: '#EDF4DC',
  paleAmber: '#F8F3DC',
  danger: '#C2493F',
} as const;

export const themes = {
  light: {
    background: palette.paper,
    surface: palette.white,
    text: palette.forest,
    muted: '#6B7A55',
    border: palette.line,
    accent: palette.limeDeep,
    accentText: '#356B00',
    accentSoft: palette.paleSage,
    secondary: '#8AA91C',
    track: '#E4EAD6',
    tab: '#EDF2E0',
  },
  dark: {
    background: '#050505',
    surface: '#14180D',
    text: '#F2F5EC',
    muted: '#9AA884',
    border: '#262C1B',
    accent: palette.lime,
    accentText: palette.lime,
    accentSoft: '#1E270F',
    secondary: '#BBE85E',
    track: '#222A14',
    tab: '#0A0C07',
  },
} as const;

export type ThemeMode = keyof typeof themes;
export type ThemeColors = (typeof themes)[ThemeMode];
