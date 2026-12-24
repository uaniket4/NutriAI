import { useCoachStore } from '@/features/coach/coach-store';
import { useMealDiaryStore } from '@/features/meals/meal-diary-store';

// Clears every user-scoped in-memory store. Called whenever the authenticated
// user identity changes (sign-out or sign-in as a different account) so one
// account's private data can never surface in another account's session.
// Nothing here is persisted to disk, so a fresh sign-in always reloads
// authoritative server state.
export function resetUserDataStores(): void {
  useCoachStore.getState().reset();
  useMealDiaryStore.getState().clear();
}
