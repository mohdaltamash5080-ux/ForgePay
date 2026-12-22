import { pino, type DestinationStream } from 'pino';

/** Values under these names are replaced with "[redacted]" before a line is written. */
const SENSITIVE = ['password', 'token', 'csrfToken', 'secret', 'keyHash', 'passwordHash'];

export function createLogger(level: string, destination?: DestinationStream) {
  return pino(
    {
      level,
      redact: {
        paths: [
          'req.headers.cookie',
          'req.headers.authorization',
          'req.headers["x-csrf-token"]',
          'res.headers["set-cookie"]',
          ...SENSITIVE,
          ...SENSITIVE.map((name) => `*.${name}`),
        ],
        censor: '[redacted]',
      },
    },
    destination,
  );
}
