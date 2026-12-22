'use client';

import type { DeliveryDetail, DeliveryRow } from '@forgepay/contracts';
import { toast } from 'sonner';
import { CodeBlock } from '@/components/code-block';
import { Dialog } from '@/components/dialog';
import { StatusBadge } from '@/components/status';
import { Button, ErrorState, Notice, Skeleton } from '@/components/ui';
import { useMerchant, useMerchantData } from '@/lib/session';
import { useChange } from '@/lib/use-change';

type Props = { deliveryId: string | null; canResend: boolean; onClose: () => void };

export function DeliveryDialog({ deliveryId, canResend, onClose }: Props) {
  return (
    <Dialog open={deliveryId !== null} onOpenChange={(open) => !open && onClose()} title="Delivery">
      {deliveryId && <Detail id={deliveryId} canResend={canResend} onClose={onClose} />}
    </Dialog>
  );
}

const pretty = (json: string) => JSON.stringify(JSON.parse(json), null, 2);

function Detail({ id, canResend, onClose }: { id: string; canResend: boolean; onClose(): void }) {
  const { merchant } = useMerchant();
  const path = `/webhook-deliveries/${id}`;
  const { data, error, refetch } = useMerchantData<DeliveryDetail>(path);
  const resend = useChange<DeliveryRow>(
    () => ({ path: `${path}/resend` }),
    () => {
      toast.success('Sending again. The result appears in the history.');
      onClose();
    },
  );
  if (!data) {
    return error ? (
      <ErrorState message={error.message} onRetry={() => void refetch()} />
    ) : (
      <Skeleton className="h-60" />
    );
  }
  return (
    <div className="grid min-w-0 gap-4">
      <div className="grid gap-1 text-sm">
        <StatusBadge status={data.status} />
        <p className="text-muted">
          {data.eventType}, attempt {data.attemptNumber}
          {data.durationMs !== null && `, took ${data.durationMs} ms`}
        </p>
        {data.errorMessage && <p>{data.errorMessage}</p>}
      </div>
      <div className="grid min-w-0 gap-1.5">
        <h3 className="text-sm font-medium">What we sent</h3>
        <CodeBlock label="What we sent">{pretty(data.requestBody)}</CodeBlock>
      </div>
      {data.responseBody && (
        <div className="grid min-w-0 gap-1.5">
          <h3 className="text-sm font-medium">What came back (status {data.responseStatus})</h3>
          <CodeBlock label="What came back">{data.responseBody}</CodeBlock>
        </div>
      )}
      {resend.error && <Notice tone="danger">{resend.error.message}</Notice>}
      {merchant.role === 'OWNER' && canResend && (
        <Button disabled={resend.isPending} onClick={() => resend.mutate()}>
          Send again now
        </Button>
      )}
    </div>
  );
}
