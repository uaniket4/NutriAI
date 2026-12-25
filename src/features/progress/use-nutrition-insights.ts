import { useCallback, useEffect, useState } from 'react';

import { useAuth } from '@/features/auth/AuthProvider';
import { usePremium } from '@/features/premium/premium-store';
import {
  fetchNutritionInsights,
  PremiumRequiredError,
  type NutritionInsights,
} from '@/features/progress/insights-service';

export type InsightsState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ready'; insights: NutritionInsights }
  | { status: 'locked' }
  | { status: 'error' };

/**
 * Loads server-enforced Premium insights. The RPC re-checks entitlement, so
 * 'locked' can appear even when the client flag says premium (e.g. a lapsed
 * subscription the client has not refreshed yet).
 */
export function useNutritionInsights(): { state: InsightsState; refresh: () => Promise<void> } {
  const { session } = useAuth();
  const { isPremium } = usePremium();
  const userId = session?.user.id ?? null;
  const [state, setState] = useState<InsightsState>({ status: 'idle' });

  const refresh = useCallback(async () => {
    // Yield first so state updates are never synchronous inside the mount
    // effect (react-hooks/set-state-in-effect); the fetch below is async
    // anyway, so this costs nothing.
    await Promise.resolve();
    if (!userId || !isPremium) {
      setState({ status: 'idle' });
      return;
    }
    setState({ status: 'loading' });
    try {
      const insights = await fetchNutritionInsights();
      setState({ status: 'ready', insights });
    } catch (error) {
      setState({ status: error instanceof PremiumRequiredError ? 'locked' : 'error' });
    }
  }, [isPremium, userId]);

  useEffect(() => {
    // Data fetch on mount/entitlement change; state updates land after the
    // async RPC resolves. Same pattern as FoodSearchExperience.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refresh();
  }, [refresh]);

  return { state, refresh };
}
