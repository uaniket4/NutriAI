import { create } from 'zustand';

import type { PurchasesAvailability } from './purchases-core';
import {
  configurePurchases,
  fetchPremiumState,
  fetchServerPremiumState,
  getPurchasesAvailability,
  onCustomerInfoUpdate,
  signOutPurchasesUser,
  type PremiumState,
} from './purchases-service';

type PremiumStore = {
  isPremium: boolean;
  expiresAt: string | null;
  availability: PurchasesAvailability;
  initialised: boolean;
  setPremiumState: (state: PremiumState) => void;
  initialise: (supabaseUserId?: string | null) => Promise<void>;
  refresh: () => Promise<void>;
  reset: () => Promise<void>;
};

let unsubscribe: (() => void) | null = null;

/**
 * App-wide premium state. Nothing is gated on this yet — screens may read
 * `usePremium()` to show upsells; feature gating is Aniket's later call.
 */
export const usePremiumStore = create<PremiumStore>()((set, get) => ({
  isPremium: false,
  expiresAt: null,
  availability: getPurchasesAvailability(),
  initialised: false,
  setPremiumState: (state) => set({ isPremium: state.isPremium, expiresAt: state.expiresAt }),
  initialise: async (supabaseUserId) => {
    const availability = await configurePurchases(supabaseUserId);
    set({ availability, initialised: true });
    if (availability.status !== 'ready') return;
    unsubscribe?.();
    unsubscribe = onCustomerInfoUpdate((state) => get().setPremiumState(state));
    await get().refresh();
  },
  refresh: async () => {
    try {
      // The subscriptions-row check is what quota functions enforce, so it
      // wins when reachable; RevenueCat CustomerInfo is the fallback (and
      // still supplies expiresAt for display).
      const [client, server] = await Promise.all([fetchPremiumState(), fetchServerPremiumState()]);
      get().setPremiumState({
        isPremium: server?.isPremium ?? client.isPremium,
        expiresAt: client.expiresAt,
      });
    } catch {
      // Keep last known state; paywall surfaces its own errors.
    }
  },
  reset: async () => {
    await signOutPurchasesUser();
    set({ isPremium: false, expiresAt: null });
  },
}));

export function usePremium() {
  const isPremium = usePremiumStore((state) => state.isPremium);
  const expiresAt = usePremiumStore((state) => state.expiresAt);
  const availability = usePremiumStore((state) => state.availability);
  return { isPremium, expiresAt, availability, purchasesAvailable: availability.status === 'ready' };
}
