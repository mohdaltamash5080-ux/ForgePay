import { OPERATIONS, toSchema, type JsonSchema, type Operation } from '@forgepay/contracts/openapi';
import type { Metadata } from 'next';
import { TextLink } from '@/components/ui';
import { API_URL } from '@/lib/site';
import { Code, DocsPage, DocsTable, Section } from '../docs-page';

export const metadata: Metadata = { title: 'API reference' };

const TAGS = [...new Set(OPERATIONS.map(({ tag }) => tag))];
const idOf = (tag: string) => tag.toLowerCase().replaceAll(' ', '-');

function typeOf(schema: JsonSchema): string {
  if (schema.anyOf) return schema.anyOf.map(typeOf).join(' or ');
  if (schema.const) return `"${schema.const}"`;
  if (schema.enum) return schema.enum.map((value) => `"${value}"`).join(', ');
  if (schema.type === 'array') return `list of ${typeOf(schema.items ?? {})}`;
  if (schema.format === 'date-time') return 'time';
  if (schema.type === 'integer') return 'whole number';
  if (schema.type === 'boolean') return 'true or false';
  if (schema.type === 'string') return 'text';
  return schema.type ?? 'any';
}

/** One row per field. Fields inside an object appear as "customer.email". */
function rowsOf(schema: JsonSchema, showRequired: boolean, prefix = ''): React.ReactNode[][] {
  return Object.entries(schema.properties ?? {}).flatMap(([name, field]) => {
    const inner = field.anyOf?.find((option) => option.properties) ?? field;
    const list = inner.type === 'array' ? inner.items : undefined;
    const required = schema.required?.includes(name);
    const about = field.description ?? field.anyOf?.find((o) => o.description)?.description;
    return [
      [
        <Code key="n">{prefix + name}</Code>,
        <>
          {typeOf(field)}
          {about && <span className="block text-muted">{about}</span>}
        </>,
        ...(showRequired ? [required ? 'Required' : 'Optional'] : []),
      ],
      ...rowsOf(inner, showRequired, `${prefix}${name}.`),
      ...(list ? rowsOf(list, showRequired, `${prefix}${name}[].`) : []),
    ];
  });
}

function OperationDoc({ operation }: { operation: Operation }) {
  const { method, path, summary, access, input, query, output, isList, errors } = operation;
  const label = `${method.toUpperCase()} ${path}`;
  return (
    <article aria-label={label} className="grid min-w-0 gap-3 border-t border-line pt-6">
      <div className="grid gap-1">
        <h3 className="text-lg font-semibold">{summary}</h3>
        <p className="text-sm break-all">
          <code>
            <strong className={method === 'post' ? 'text-accent' : 'text-success'}>
              {method.toUpperCase()}
            </strong>{' '}
            /api/v1{path}
          </code>
        </p>
        <p className="text-sm text-muted">
          {access === 'public' ? (
            'Uses a public key.'
          ) : (
            <>
              Needs <Code>{access}</Code>
              {method === 'post' && (
                <>
                  {' '}
                  and an <Code>Idempotency-Key</Code> header
                </>
              )}
              .
            </>
          )}
          {errors.length > 0 && <> Can fail with {errors.join(', ')}.</>}
        </p>
      </div>
      {input && (
        <DocsTable
          label={`What to send: ${label}`}
          head={['Send', 'Type', 'Needed']}
          rows={rowsOf(toSchema(input), true)}
        />
      )}
      {query && (
        <DocsTable
          label={`Filters: ${label}`}
          head={['Add to the address', 'Type', 'Needed']}
          rows={rowsOf(toSchema(query), true).map(([name, type]) => [name, type, 'Optional'])}
        />
      )}
      <details className="rounded-lg border border-line bg-surface">
        <summary className="cursor-pointer px-4 py-3 text-sm font-medium">
          {isList ? 'What each item in the answer contains' : 'What the answer contains'}
        </summary>
        <div className="border-t border-line p-3">
          <DocsTable
            label={`Answer: ${label}`}
            head={['Field', 'Type']}
            rows={rowsOf(toSchema(output), false)}
          />
        </div>
      </details>
    </article>
  );
}

export default function ReferencePage() {
  return (
    <DocsPage
      title="API reference"
      intro={
        <>
          All addresses start with <Code>{API_URL}</Code>. Answers are JSON, with the result inside{' '}
          <Code>data</Code>. For Postman or Swagger, import{' '}
          <TextLink href="/api/v1/openapi.json">openapi.json</TextLink>.
        </>
      }
      sections={TAGS.map((tag) => [idOf(tag), tag])}
    >
      {TAGS.map((tag) => (
        <Section key={tag} id={idOf(tag)} title={tag}>
          {OPERATIONS.filter((operation) => operation.tag === tag).map((operation) => (
            <OperationDoc key={operation.method + operation.path} operation={operation} />
          ))}
        </Section>
      ))}
    </DocsPage>
  );
}
