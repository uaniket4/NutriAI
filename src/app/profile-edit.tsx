import { router } from 'expo-router';

import { AuthenticatedGate } from '@/components/AuthenticatedGate';
import { ProfileForm } from '@/features/profile/ProfileForm';

export default function ProfileEditRoute() {
  return (
    <AuthenticatedGate allowIncompleteProfile>
      <ProfileForm mode="edit" onSaved={() => router.back()} />
    </AuthenticatedGate>
  );
}
