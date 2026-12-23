import type { RecoveryCodes, TwoFactorSetup } from '@forgepay/contracts';
import type { User } from '@forgepay/db';
import { createSecretBox } from '@forgepay/queue';
import type { Request } from 'express';
import type { Deps } from '../../deps.ts';
import { writeAudit } from '../../lib/audit.ts';
import { hashToken } from '../../lib/crypto.ts';
import { ApiError } from '../../lib/errors.ts';
import {
  createRecoveryCodes,
  createTotpSecret,
  findTotpStep,
  tidyCode,
  totpUri,
} from '../../lib/totp.ts';

/** Two-step login: a code from an authenticator app, asked for after the password. */
export function createTwoFactor({ db, config }: Deps) {
  const box = createSecretBox(config.APP_SECRET);

  /** Accepts each code once, even when two requests bring it at the same moment. */
  async function useCode(user: User, input: string): Promise<boolean> {
    const code = tidyCode(input);
    if (/^\d{6}$/.test(code)) {
      if (!user.encryptedTotpSecret) return false;
      const step = findTotpStep(box.open(user.encryptedTotpSecret), code, new Date());
      if (step === null) return false;
      const { count } = await db.user.updateMany({
        where: { id: user.id, totpLastStep: { lt: step } },
        data: { totpLastStep: step },
      });
      return count > 0;
    }
    const hash = hashToken(code);
    const used = await db.$executeRaw`
      UPDATE users SET "recoveryCodeHashes" = array_remove("recoveryCodeHashes", ${hash})
      WHERE id = ${user.id} AND ${hash} = ANY("recoveryCodeHashes")`;
    return used > 0;
  }

  const wrongCode = () =>
    new ApiError('INVALID_TWO_FACTOR_CODE', 'This code is not correct, or was already used.', {
      fields: { code: 'Check the code, or wait for the next one' },
    });

  return {
    async check(user: User, code: string): Promise<void> {
      if (!(await useCode(user, code))) throw wrongCode();
    },

    /** Prepares a secret. Nothing changes at login until a first code proves that it works. */
    async setUp(user: User): Promise<TwoFactorSetup> {
      const secret = createTotpSecret();
      const { count } = await db.user.updateMany({
        where: { id: user.id, totpEnabledAt: null },
        data: { encryptedTotpSecret: box.seal(secret), totpLastStep: 0 },
      });
      if (count === 0) throw new ApiError('FORBIDDEN', 'Two-step login is already on.');
      return { secret, uri: totpUri(secret, user.email) };
    },

    async turnOn(req: Request, user: User, code: string): Promise<RecoveryCodes> {
      if (user.totpEnabledAt) throw new ApiError('FORBIDDEN', 'Two-step login is already on.');
      if (!(await useCode(user, code))) throw wrongCode();
      const recoveryCodes = createRecoveryCodes();
      await db.$transaction(async (tx) => {
        const { count } = await tx.user.updateMany({
          // The secret must still be the one that the code was checked with.
          where: {
            id: user.id,
            totpEnabledAt: null,
            encryptedTotpSecret: user.encryptedTotpSecret,
          },
          data: {
            totpEnabledAt: new Date(),
            recoveryCodeHashes: recoveryCodes.map((c) => hashToken(tidyCode(c))),
          },
        });
        if (count === 0) throw wrongCode();
        await writeAudit(tx, req, { action: 'auth.two_factor_enabled', actorId: user.id });
      });
      return { recoveryCodes };
    },

    async turnOff(req: Request, user: User, code: string): Promise<void> {
      if (!user.totpEnabledAt) throw new ApiError('FORBIDDEN', 'Two-step login is already off.');
      if (!(await useCode(user, code))) throw wrongCode();
      await db.$transaction(async (tx) => {
        await tx.user.update({
          where: { id: user.id },
          data: { totpEnabledAt: null, encryptedTotpSecret: null, recoveryCodeHashes: [] },
        });
        await writeAudit(tx, req, { action: 'auth.two_factor_disabled', actorId: user.id });
      });
    },
  };
}
