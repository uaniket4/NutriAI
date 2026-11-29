import { ProfileScreen } from '@/features/profile/ProfileScreen';
import { AuthenticatedGate } from '@/components/AuthenticatedGate';

export default function ProfileRoute() {
  return <AuthenticatedGate allowIncompleteProfile><ProfileScreen /></AuthenticatedGate>;
}
