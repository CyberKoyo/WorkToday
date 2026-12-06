import { describe, it, expect } from 'vitest';
import { confirmsSubmit } from '../../src/tracker/sent';

describe('confirmsSubmit', () => {
  it('reads the usual confirmations', () => {
    for (const t of ['Thank you for applying!', 'Thanks for applying to Acme', 'Thank you for your application.',
      'Application submitted', 'Your application was successfully submitted.', 'Your application has been received',
      "We've received your application"]) expect(confirmsSubmit(t), t).toBe(true);
  });
  it('not a posting or a form', () => {
    for (const t of ['Once your application is submitted, a recruiter will reach out.', 'Applications received after May 1',
      'Submit application', 'Thank you for your interest in Acme']) expect(confirmsSubmit(t), t).toBe(false);
  });
});
