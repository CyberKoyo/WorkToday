import { describe, it, expect } from 'vitest';
import type { FieldDescriptor } from '@wf/shared';
import { localKey } from '../../src/api/localMap';

const F = (label: string, kind: FieldDescriptor['kind'] = 'text', section?: string): FieldDescriptor =>
  ({ id: 'wf-0', label, kind, required: false, ...(section ? { section } : {}) });

describe('localKey', () => {
  it.each([
    ['First Name', 'firstName'], ['Legal last name', 'lastName'], ['Preferred name', 'preferredName'], ['Email Address', 'email'],
    ['Mobile phone', 'phone'], ['Address Line 1', 'addressLine1'], ['Apt / Suite', 'addressLine2'], ['City', 'city'],
    ['ZIP / Postal Code', 'postalCode'], ['State', 'state'], ['Country', 'country'], ['LinkedIn Profile', 'linkedinUrl'],
    ['GitHub URL', 'githubUrl'], ['Portfolio', 'websiteUrl'], ['Phone type', null], ['Why us?', null],
  ])('%s -> %s', (label, key) => expect(localKey(F(label))).toBe(key));
  it('resume only for a file box, and a file box only for the resume', () => {
    expect(localKey(F('Resume/CV', 'file'))).toBe('resumeFile');
    expect(localKey(F('Resume', 'textarea'))).toBeNull();
    expect(localKey(F('Email', 'file'))).toBeNull();
  });
  it('row fields only inside their section', () => {
    expect(localKey(F('Job Title', 'text', 'Work Experience 1'))).toBe('work.title');
    expect(localKey(F('School', 'text', 'Education 2'))).toBe('edu.school');
    expect(localKey(F('Job Title'))).toBeNull();
  });
});
