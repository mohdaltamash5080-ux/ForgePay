import type { Metadata } from 'next';
import { VerifyForm } from './verify-form';

export const metadata: Metadata = { title: 'Verify your email' };

export default function VerifyEmailPage() {
  return <VerifyForm />;
}
