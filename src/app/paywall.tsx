import { AuthenticatedGate } from '@/components/AuthenticatedGate';
import { PaywallScreen } from '@/features/paywall/PaywallScreen';

export default function PaywallRoute() {
  return <AuthenticatedGate><PaywallScreen /></AuthenticatedGate>;
}
