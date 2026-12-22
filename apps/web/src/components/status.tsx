import type {
  AdminDisputeRow,
  AdminMerchantRow,
  AdminRiskFlagRow,
  ApiKeyRow,
  DeliveryRow,
  PaymentBody,
  PaymentLinkBody,
  RefundBody,
} from '@forgepay/contracts';
import {
  Ban,
  Check,
  CircleAlert,
  Clock,
  RotateCcw,
  ShieldCheck,
  ShoppingBag,
  TimerOff,
  X,
  type LucideIcon,
} from 'lucide-react';
import { cn } from './ui';

type Tone = 'success' | 'danger' | 'warning' | 'neutral' | 'accent';
export type StatusName =
  | PaymentBody['status']
  | RefundBody['status']
  | ApiKeyRow['status']
  | DeliveryRow['status']
  | PaymentLinkBody['status']
  | AdminMerchantRow['status']
  | AdminDisputeRow['status']
  | AdminRiskFlagRow['status']
  | 'ORDER_CREATED';

export const STATUS: Record<StatusName, { label: string; tone: Tone; Icon: LucideIcon }> = {
  ORDER_CREATED: { label: 'Order created', tone: 'neutral', Icon: ShoppingBag },
  PENDING: { label: 'Pending', tone: 'warning', Icon: Clock },
  AUTHORISED: { label: 'Authorised', tone: 'accent', Icon: ShieldCheck },
  CAPTURED: { label: 'Captured', tone: 'success', Icon: Check },
  SUCCEEDED: { label: 'Succeeded', tone: 'success', Icon: Check },
  FAILED: { label: 'Failed', tone: 'danger', Icon: X },
  EXPIRED: { label: 'Expired', tone: 'neutral', Icon: TimerOff },
  CANCELLED: { label: 'Cancelled', tone: 'neutral', Icon: Ban },
  PARTIALLY_REFUNDED: { label: 'Partly refunded', tone: 'accent', Icon: RotateCcw },
  ACTIVE: { label: 'Active', tone: 'success', Icon: Check },
  DISABLED: { label: 'Switched off', tone: 'neutral', Icon: Ban },
  REVOKED: { label: 'Revoked', tone: 'neutral', Icon: Ban },
  COMPLETED: { label: 'Limit reached', tone: 'accent', Icon: Check },
  DEAD: { label: 'Gave up', tone: 'danger', Icon: CircleAlert },
  SUSPENDED: { label: 'Suspended', tone: 'danger', Icon: Ban },
  OPEN: { label: 'Open', tone: 'warning', Icon: CircleAlert },
  WON: { label: 'Merchant won', tone: 'success', Icon: Check },
  LOST: { label: 'Customer won', tone: 'neutral', Icon: X },
  CLEARED: { label: 'Nothing wrong', tone: 'success', Icon: Check },
  CONFIRMED: { label: 'Real problem', tone: 'danger', Icon: CircleAlert },
  REFUNDED: { label: 'Refunded', tone: 'accent', Icon: RotateCcw },
};

const TEXT: Record<Tone, string> = {
  success: 'text-success',
  danger: 'text-danger',
  warning: 'text-warning',
  neutral: 'text-muted',
  accent: 'text-accent',
};
const FILL: Record<Tone, string> = {
  success: 'bg-success/15',
  danger: 'bg-danger/15',
  warning: 'bg-warning-tint',
  neutral: 'bg-muted/15',
  accent: 'bg-accent/15',
};

export function StatusBadge({ status }: { status: StatusName }) {
  const { label, tone, Icon } = STATUS[status];
  return (
    <span className="inline-flex items-center gap-1.5 text-sm font-medium whitespace-nowrap">
      <Icon aria-hidden="true" className={cn('size-4', TEXT[tone])} strokeWidth={2.5} />
      {label}
    </span>
  );
}

// Each step is cut at the slant of the ForgePay mark, so the steps lock together.
const CUT = '1.25rem';
const FIRST = `polygon(0 0, 100% 0, calc(100% - ${CUT}) 100%, 0 100%)`;
const LAST = `polygon(${CUT} 0, 100% 0, 100% 100%, 0 100%)`;
const MIDDLE = `polygon(${CUT} 0, 100% 0, calc(100% - ${CUT}) 100%, 0 100%)`;

export type TrackStep = { status: StatusName; note?: string | undefined };

/** The route a payment took, one step per status. Stacks on narrow screens. */
export function PaymentTrack({ steps }: { steps: TrackStep[] }) {
  return (
    <ol className="grid gap-1 sm:flex sm:gap-0">
      {steps.map(({ status, note }, index) => {
        const { label, tone, Icon } = STATUS[status];
        return (
          <li
            key={index}
            style={{ clipPath: index === 0 ? FIRST : index === steps.length - 1 ? LAST : MIDDLE }}
            className={cn(
              'flex min-w-0 flex-1 items-center gap-3 py-3 pr-7 pl-7 sm:-ml-3.5 sm:block sm:py-4 sm:first:ml-0 sm:first:pl-5',
              FILL[tone],
            )}
          >
            <Icon
              aria-hidden="true"
              className={cn('size-5 shrink-0', TEXT[tone])}
              strokeWidth={2.5}
            />
            <span className="min-w-0 sm:mt-2 sm:block">
              <span className="block text-sm font-semibold">{label}</span>
              {note && <span className="block text-sm text-ink">{note}</span>}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
