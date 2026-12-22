import { cva, type VariantProps } from 'class-variance-authority';
import { clsx, type ClassValue } from 'clsx';
import { ChevronDown, CircleAlert } from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';
import { twMerge } from 'tailwind-merge';

/** Joins class names; when two conflict, the later one wins. */
export const cn = (...classes: ClassValue[]) => twMerge(clsx(classes));

export const buttonClass = cva(
  'inline-flex items-center justify-center gap-2 rounded-md text-sm font-semibold whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-60',
  {
    variants: {
      variant: {
        primary: 'bg-accent text-on-accent hover:bg-accent-hover',
        secondary: 'border border-line bg-surface text-ink hover:border-muted',
        ghost: 'text-muted hover:bg-line/50 hover:text-ink',
        danger: 'bg-danger text-page hover:opacity-90',
      },
      size: { normal: 'min-h-11 px-4', small: 'min-h-9 px-3', icon: 'size-10' },
    },
    defaultVariants: { variant: 'primary', size: 'normal' },
  },
);

export function Button({
  variant,
  size,
  className,
  ...props
}: ComponentProps<'button'> & VariantProps<typeof buttonClass>) {
  return (
    <button type="button" {...props} className={cn(buttonClass({ variant, size }), className)} />
  );
}

export const inputClass =
  'min-h-11 w-full rounded-md border border-line bg-surface px-3 text-base disabled:opacity-60 aria-invalid:border-danger';

type FieldProps = ComponentProps<'input'> & {
  name: string;
  label: string;
  hint?: string | undefined;
  error?: string | undefined;
};

export function Field({ name, label, hint, error, className, ...props }: FieldProps) {
  const note = error ?? hint;
  return (
    <div className="grid gap-1.5">
      <label htmlFor={name} className="text-sm font-medium">
        {label}
      </label>
      <input
        id={name}
        name={name}
        aria-invalid={Boolean(error)}
        aria-describedby={note ? `${name}-note` : undefined}
        className={cn(inputClass, className)}
        {...props}
      />
      {note && <FieldNote id={`${name}-note`} text={note} isError={Boolean(error)} />}
    </div>
  );
}

export function FieldNote({ id, text, isError }: { id: string; text: string; isError: boolean }) {
  return (
    <p id={id} className={cn('text-sm', isError ? 'text-danger' : 'text-muted')}>
      {text}
    </p>
  );
}

/** A compact dropdown for filters. */
export function FilterSelect({
  label,
  className,
  ...props
}: ComponentProps<'select'> & { label: string }) {
  return (
    <span className={cn('relative inline-block', className)}>
      <select
        aria-label={label}
        className="min-h-10 w-full appearance-none rounded-md border border-line bg-surface pr-8 pl-3 text-sm font-medium"
        {...props}
      />
      <ChevronDown
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 right-2.5 size-4 -translate-y-1/2 text-muted"
      />
    </span>
  );
}

export function Notice({ tone, children }: { tone: 'danger' | 'success'; children: ReactNode }) {
  return (
    <div
      role={tone === 'danger' ? 'alert' : 'status'}
      className={cn(
        'rounded-md border px-3 py-2.5 text-sm',
        tone === 'danger' ? 'border-danger text-danger' : 'border-success text-success',
      )}
    >
      {children}
    </div>
  );
}

export function TextLink(props: ComponentProps<'a'>) {
  return (
    <a
      {...props}
      className="font-medium text-accent underline underline-offset-4 hover:text-accent-hover"
    />
  );
}

export function PageHeader({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
      <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('rounded-md bg-line/70 motion-safe:animate-pulse', className)} />;
}

export function LoadingRows({ label }: { label: string }) {
  return (
    <div role="status" aria-label={label} className="grid gap-px">
      {Array.from({ length: 6 }, (_, i) => (
        <Skeleton key={i} className="h-14 rounded-none" />
      ))}
    </div>
  );
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="grid justify-items-start gap-2 px-5 py-10">
      <p className="font-semibold">{title}</p>
      {children && <div className="max-w-prose text-sm text-muted">{children}</div>}
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 px-5 py-8 text-sm">
      <CircleAlert aria-hidden="true" className="size-5 text-danger" />
      <p>{message}</p>
      <Button variant="secondary" size="small" onClick={onRetry}>
        Try again
      </Button>
    </div>
  );
}
