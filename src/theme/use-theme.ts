import { useAppStore } from '@/state/app-store';
import { themes } from '@/theme/palette';

export const useTheme = () => themes[useAppStore((state) => state.theme)];
