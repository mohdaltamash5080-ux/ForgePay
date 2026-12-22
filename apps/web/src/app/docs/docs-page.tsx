import type { ReactNode } from 'react';

type Props = {
  title: string;
  intro: ReactNode;
  sections: [id: string, title: string][];
  children: ReactNode;
};

/** The frame of a documentation page: a list of sections beside the text. */
export function DocsPage({ title, intro, sections, children }: Props) {
  return (
    <div className="grid gap-x-14 py-8 lg:grid-cols-[13rem_minmax(0,1fr)] lg:py-12">
      <nav aria-label="On this page" className="mb-8 lg:mb-0">
        <ul className="flex flex-wrap gap-x-5 gap-y-1 lg:sticky lg:top-8 lg:grid lg:border-l lg:border-line">
          {sections.map(([id, label]) => (
            <li key={id}>
              <a href={`#${id}`} className="block py-1.5 text-sm text-muted hover:text-ink lg:pl-4">
                {label}
              </a>
            </li>
          ))}
        </ul>
      </nav>
      <main className="grid min-w-0 gap-14">
        <div className="grid gap-3">
          <h1 className="text-3xl font-extrabold tracking-tight sm:text-4xl">{title}</h1>
          <div className="max-w-prose text-lg text-muted">{intro}</div>
        </div>
        {children}
      </main>
    </div>
  );
}

export function Section({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      className="grid min-w-0 scroll-mt-6 gap-4 [&>ol]:grid [&>ol]:max-w-prose [&>ol]:list-decimal [&>ol]:gap-2 [&>ol]:pl-5 [&>p]:max-w-prose [&>ul]:grid [&>ul]:max-w-prose [&>ul]:list-disc [&>ul]:gap-2 [&>ul]:pl-5"
    >
      <h2 id={`${id}-title`} className="text-2xl font-bold tracking-tight">
        {title}
      </h2>
      {children}
    </section>
  );
}

export const Code = ({ children }: { children: ReactNode }) => (
  <code className="rounded-sm bg-line/50 px-1 py-0.5 text-[0.9em] break-words">{children}</code>
);

/** A table that scrolls sideways by itself on narrow screens. */
export function DocsTable({
  label,
  head,
  rows,
}: {
  label: string;
  head: string[];
  rows: ReactNode[][];
}) {
  return (
    <div
      tabIndex={0}
      role="region"
      aria-label={label}
      className="overflow-x-auto rounded-lg border border-line bg-surface"
    >
      <table className="w-full text-left text-sm">
        <thead className="border-b border-line text-muted">
          <tr>
            {head.map((name) => (
              <th key={name} className="px-4 py-2.5 font-medium">
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((cells, row) => (
            <tr key={row}>
              {cells.map((cell, index) => (
                <td key={index} className="px-4 py-2.5 align-top">
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
