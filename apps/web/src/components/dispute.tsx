import type { DisputeBody, DisputeReason } from '@forgepay/contracts';
import { StatusBadge } from './status';

export const DISPUTE_REASONS_TEXT: Record<DisputeReason, string> = {
  NOT_RECOGNISED: 'The customer does not recognise the payment',
  NOT_RECEIVED: 'The customer says it never arrived',
  NOT_AS_DESCRIBED: 'The customer says it is not what was promised',
  CHARGED_TWICE: 'The customer says they paid twice',
};

export const DisputeBadge = ({ status }: { status: DisputeBody['status'] }) => (
  <StatusBadge status={status} />
);
