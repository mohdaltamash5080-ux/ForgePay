import { lookup as dnsLookup, type LookupAddress } from 'node:dns';
import { request as httpRequest, type IncomingMessage } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { isIP, type LookupFunction } from 'node:net';
import { hostOf, isPublicAddress } from './address.ts';

export type Outcome = {
  ok: boolean;
  responseStatus: number | null;
  responseBody: string | null;
  errorMessage: string | null;
};
export type WebhookRequest = {
  url: string;
  headers: Record<string, string>;
  body: string;
  attemptNumber: number;
};
export type Send = (request: WebhookRequest) => Promise<Outcome>;

const KEPT_RESPONSE_BYTES = 2_000;

type Resolver = (
  host: string,
  options: { all: true },
  callback: (error: NodeJS.ErrnoException | null, addresses: LookupAddress[]) => void,
) => void;

const BLOCKED = 'EPRIVATEADDRESS';
const blocked = () =>
  Object.assign(new Error('The address leads to a private network'), { code: BLOCKED });

/**
 * Looks a name up and refuses private addresses. The connection then uses the
 * very address that was checked, so the name cannot change in between.
 */
const guardedLookup =
  (resolve: Resolver): LookupFunction =>
  (host, options, callback) => {
    resolve(host, { ...options, all: true }, (error, addresses) => {
      if (error) return callback(error, '');
      const first = addresses[0];
      if (!first || addresses.some(({ address }) => !isPublicAddress(address))) {
        return callback(blocked(), '');
      }
      if (options.all) callback(null, addresses);
      else callback(null, first.address, first.family);
    });
  };

function explain(error: unknown, timeoutMs: number): string {
  const { name, code } = error as { name?: string; code?: string };
  if (name === 'AbortError' || name === 'TimeoutError') {
    return `No answer within ${timeoutMs / 1000} seconds`;
  }
  switch (code) {
    case BLOCKED:
      return 'Refused: the address leads to a private network';
    case 'ENOTFOUND':
    case 'EAI_AGAIN':
      return 'The web address could not be found';
    case 'ECONNREFUSED':
      return 'The server refused the connection';
    case 'ECONNRESET':
      return 'The server closed the connection without answering';
    default:
      return `Could not connect (${code ?? 'unknown reason'})`;
  }
}

/** Reads the start of the answer. The status already decided the outcome. */
async function readStart(response: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  try {
    for await (const chunk of response) {
      chunks.push(chunk as Buffer);
      size += (chunk as Buffer).length;
      if (size >= KEPT_RESPONSE_BYTES) break;
    }
  } catch {
    // The connection broke or time ran out: keep what arrived.
  }
  response.destroy();
  // PostgreSQL text cannot hold a zero byte.
  return Buffer.concat(chunks)
    .subarray(0, KEPT_RESPONSE_BYTES)
    .toString('utf8')
    .replaceAll('\0', '');
}

type Options = {
  /** Lets a developer's own computer receive webhooks. Never use it on a server. */
  allowPrivate: boolean;
  timeoutMs?: number;
  /** Tests replace this to act out a hostile name server. */
  resolve?: Resolver;
};

export function createSender({
  allowPrivate,
  timeoutMs = 10_000,
  resolve = dnsLookup,
}: Options): Send {
  return async ({ url: address, headers, body, attemptNumber }) => {
    const url = new URL(address);
    const practice = simulate(url, attemptNumber);
    if (practice) return practice;
    const host = hostOf(url);
    const signal = AbortSignal.timeout(timeoutMs);
    try {
      // Names are checked during lookup, but a plain IP address skips that step.
      if (!allowPrivate && isIP(host) && !isPublicAddress(host)) throw blocked();
      const response = await new Promise<IncomingMessage>((done, fail) => {
        const start = url.protocol === 'https:' ? httpsRequest : httpRequest;
        const request = start(
          url,
          {
            method: 'POST',
            headers: { ...headers, 'Content-Length': Buffer.byteLength(body) },
            agent: false, // a fresh connection each time, so every one is checked
            signal,
            ...(!allowPrivate && { lookup: guardedLookup(resolve) }),
          },
          done,
        );
        request.on('error', fail);
        request.end(body);
      });
      const status = response.statusCode ?? 0;
      const ok = status >= 200 && status < 300;
      // Redirects are not followed: they could lead anywhere.
      const redirected = status >= 300 && status < 400;
      return {
        ok,
        responseStatus: status,
        responseBody: await readStart(response),
        errorMessage: ok
          ? null
          : redirected
            ? 'The server answered with a redirect, which is not followed'
            : `The server answered with status ${status}`,
      };
    } catch (error) {
      return {
        ok: false,
        responseStatus: null,
        responseBody: null,
        errorMessage: explain(error, timeoutMs),
      };
    }
  };
}

/** The test cards of webhooks. ".test" names never exist on the real internet. */
export const PRACTICE_HOST = 'sandbox.forgepay.test';

const answer = (status: number, text: string): Outcome => ({
  ok: status < 300,
  responseStatus: status,
  responseBody: text,
  errorMessage: status < 300 ? null : `The server answered with status ${status}`,
});

/** Practice addresses are answered here, without using the network. */
function simulate(url: URL, attemptNumber: number): Outcome | null {
  if (url.hostname !== PRACTICE_HOST) return null;
  switch (url.pathname) {
    case '/ok':
      return answer(200, 'Simulated success');
    case '/fail':
      return answer(500, 'Simulated failure');
    case '/recover':
      return attemptNumber < 3
        ? answer(503, 'Simulated failure. The third attempt will work.')
        : answer(200, 'Simulated success after two failures');
    case '/timeout':
      return {
        ok: false,
        responseStatus: null,
        responseBody: null,
        errorMessage: 'No answer in time (simulated)',
      };
    default:
      return answer(404, 'Use /ok, /fail, /recover or /timeout');
  }
}
