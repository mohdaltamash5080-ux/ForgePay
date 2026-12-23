import type { Email } from '@forgepay/queue';

// Tokens go after "#". Browsers never send that part of a link to a server, so
// it cannot end up in access logs.

export const verificationEmail = (to: string, webOrigin: string, token: string): Email => ({
  to,
  subject: 'Verify your ForgePay email address',
  text: `Welcome to ForgePay.

Open this link to verify your email address. It works once and expires in 24 hours:
${webOrigin}/verify-email#token=${token}

If you did not create this account, you can ignore this email.`,
});

export const accountExistsEmail = (to: string, webOrigin: string): Email => ({
  to,
  subject: 'You already have a ForgePay account',
  text: `Someone tried to create a ForgePay account with this email address, but you already have one.

Log in: ${webOrigin}/login
Forgot your password: ${webOrigin}/forgot-password

If this was not you, no action is needed.`,
});

export const passwordResetEmail = (to: string, webOrigin: string, token: string): Email => ({
  to,
  subject: 'Reset your ForgePay password',
  text: `Open this link to choose a new password. It works once and expires in 30 minutes:
${webOrigin}/reset-password#token=${token}

If you did not ask for this, you can ignore this email. Your password has not changed.`,
});

export const securityChangedEmail = (to: string, webOrigin: string, change: string): Email => ({
  to,
  subject: 'Your ForgePay login was changed',
  text: `${change}

If this was not you, reset your password now: ${webOrigin}/forgot-password`,
});

export const passwordChangedEmail = (to: string, webOrigin: string): Email => ({
  to,
  subject: 'Your ForgePay password was changed',
  text: `Your password was changed and every device was logged out.

If this was not you, reset your password now: ${webOrigin}/forgot-password`,
});
