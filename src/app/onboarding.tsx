import { AuthenticatedGate } from '@/components/AuthenticatedGate';
import { ProfileForm } from '@/features/profile/ProfileForm';

export default function OnboardingRoute() {
  return <AuthenticatedGate allowIncompleteProfile redirectCompleteProfile><ProfileForm mode="setup" /></AuthenticatedGate>;
}
