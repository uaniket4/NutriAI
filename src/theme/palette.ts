/**
 * NutriTone design tokens — "warm thali" palette.
 * Deep banana-leaf green + turmeric + chilli on warm cream (light),
 * the same spices lifted on a dark leaf ground (dark).
 *
 * Merged from feat/store-subscriptions-ui-redesign (canonical tokens) with
 * legacy lime/paper tokens retained for screens not yet migrated.
 */
export const palette = {
  leaf: '#173F2C',
  leafDeep: '#0E2C1E',
  forest: '#173F2C',
  cream: '#FBF6EC',
  ivory: '#FBF6EC',
  turmeric: '#E9A13B',
  amber: '#E9A13B',
  chilli: '#D95D39',
  cardamom: '#7FB069',
  sage: '#A8C69F',
  white: '#FFFFFF',
  text: '#22301F',
  muted: '#75816F',
  line: '#EAE0CC',
  paleSage: '#EAF2E2',
  paleAmber: '#FBEED3',
  paleChilli: '#FBE3D8',
  danger: '#B84D45',
  // Legacy tokens used by not-yet-migrated screens.
  ink: '#050505',
  lime: '#B1FC35',
  limeDeep: '#61C405',
  limePale: '#D3ED9F',
  olive: '#495F2C',
  gold: '#907216',
  paper: '#F2F5EC',
} as const;

export const themes = {
  light: {
    background: palette.cream,
    surface: palette.white,
    surfaceWarm: '#FFF9EE',
    text: palette.text,
    muted: palette.muted,
    border: palette.line,
    accent: palette.leaf,
    accentSoft: palette.paleSage,
    accentText: palette.leafDeep,
    secondary: palette.turmeric,
    secondarySoft: palette.paleAmber,
    spice: palette.chilli,
    spiceSoft: palette.paleChilli,
    onAccent: palette.cream,
    track: '#EFE6D2',
    tab: '#FFF9EE',
    shadow: '#8A6D3B',
  },
  dark: {
    background: '#0C1F16',
    surface: '#16301F',
    surfaceWarm: '#1C3A26',
    text: '#F6EFDD',
    muted: '#A9BBA3',
    border: '#2C4A35',
    accent: palette.sage,
    accentSoft: '#24402C',
    accentText: palette.sage,
    secondary: palette.turmeric,
    secondarySoft: '#3D2F16',
    spice: '#F08A5D',
    spiceSoft: '#40251B',
    onAccent: palette.leafDeep,
    track: '#2C4A35',
    tab: '#10271A',
    shadow: '#000000',
  },
} as const;

export type ThemeMode = keyof typeof themes;
export type ThemeColors = (typeof themes)[ThemeMode];

export const spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 28, xxxl: 36 } as const;
export const radius = { sm: 12, md: 16, lg: 22, xl: 28, pill: 999 } as const;

/** Type scale: display / title / heading / body / caption / eyebrow. */
export const typeScale = {
  display: { fontSize: 34, lineHeight: 40, letterSpacing: -0.8 },
  title: { fontSize: 28, lineHeight: 34, letterSpacing: -0.6 },
  heading: { fontSize: 19, lineHeight: 25, letterSpacing: -0.3 },
  body: { fontSize: 15, lineHeight: 22 },
  caption: { fontSize: 12.5, lineHeight: 17 },
  eyebrow: { fontSize: 11, lineHeight: 14, letterSpacing: 1.6 },
} as const;

export const cardShadow = {
  shadowOffset: { width: 0, height: 6 },
  shadowOpacity: 0.08,
  shadowRadius: 16,
  elevation: 3,
} as const;
