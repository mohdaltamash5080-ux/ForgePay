export const brandButton = 'bg-(--brand) text-(--on-brand) hover:bg-(--brand) hover:opacity-90';

/** A business's initial in its own colour. The page around it sets --brand. */
export function MerchantMark({ name }: { name: string }) {
  return (
    <div className="flex items-center gap-3">
      <span
        aria-hidden="true"
        className="grid size-10 place-items-center bg-(--brand) text-lg font-bold text-(--on-brand)"
        style={{ clipPath: 'polygon(14% 0, 100% 0, 100% 78%, 80% 100%, 0 100%, 0 22%)' }}
      >
        {name.trim().charAt(0).toUpperCase()}
      </span>
      <span className="font-semibold">{name}</span>
    </div>
  );
}
