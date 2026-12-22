/** Code that people read or copy. It can be scrolled with the keyboard. */
export function CodeBlock({ label, children }: { label: string; children: string }) {
  return (
    <pre
      tabIndex={0}
      role="region"
      aria-label={label}
      className="overflow-x-auto rounded-md border border-line bg-[#0c1220] p-4 text-sm leading-relaxed text-[#e4e8f1]"
    >
      <code>{children}</code>
    </pre>
  );
}
