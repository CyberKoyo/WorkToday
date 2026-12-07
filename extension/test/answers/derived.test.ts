import { describe, it, expect } from 'vitest';
import { derivedAnswer } from '../../src/answers/derived';
import { emptyProfile, standardKey } from '../../src/profile/profile';

// The Yes/No questions live Avature Bloomberg sent to Gemini (2026-12-06), settled from the profile instead.
const yn = ['Yes', 'No'];
const p = {
  ...emptyProfile(), city: 'New York', state: 'NY', country: 'United States',
  education: [{ school: 'Stony Brook', degree: 'BS', fieldOfStudy: 'CS', startDate: '2024-08', endDate: '2028-05', gpa: '' }],
  work: [{ title: 'Cybersecurity Research Intern', company: 'AFRL', location: '', startDate: '2026-07', endDate: '2026-08', current: false, description: '' }],
};
const office = 'This role currently requires the ability to be in-person in the office:4 days per week Are you able to meet this requirement with or without reasonable accommodation (including by working remotely where: (i) medically necessary, and (ii) the role is capable of being performed remotely)?';
const sanctions = 'Are you living in or are you currently physically located in any of the following countries or regions: Cuba, Iran, North Korea, or the Crimea, Donetsk, or Luhansk regions of Ukraine?';
const degree = "This role requires a:Master's Degree or Equivalent Experience Do you meet the above experience requirement for this role?";

describe('derivedAnswer', () => {
  it('answers what the profile settles', () => {
    expect(derivedAnswer(office, yn, p, '2026-12')).toBe('Yes');
    expect(derivedAnswer(sanctions, yn, p, '2026-12')).toBe('No');
    expect(derivedAnswer(degree, yn, p, '2026-12')).toBe('No'); // a BS due 2028 and an internship
  });
  it('nationality from US citizenship; a non-compete is No by default (live Avature)', () => {
    const nat = 'Are you a National of Cuba, Iran, North Korea or Syria?';
    expect(derivedAnswer(nat, yn, { ...p, usCitizen: 'yes' }, '2026-12')).toBe('No');
    expect(derivedAnswer(nat, yn, p, '2026-12')).toBeNull(); // citizenship not stated
    expect(derivedAnswer('Are you currently bound by a non-compete agreement?', yn, p, '2026-12')).toBe('No');
    expect(derivedAnswer('Are you bound by a noncompete?', yn, p, '2026-12')).toBe('No');
    expect(derivedAnswer('Have you signed a non-compete agreement with a current employer?', yn, p, '2026-12')).toBe('No');
    expect(derivedAnswer('Are you willing to sign a non-compete agreement?', yn, p, '2026-12')).toBeNull(); // No would refuse
    expect(derivedAnswer('Does this role require a non-compete?', yn, p, '2026-12')).toBeNull();
  });
  it('leaves what it does not', () => {
    expect(derivedAnswer(sanctions, yn, { ...p, country: '' }, '2026-12')).toBeNull(); // where they live unknown
    expect(derivedAnswer(degree, yn, { ...p, work: [{ ...p.work[0]!, title: 'Security Engineer' }] }, '2026-12')).toBeNull(); // experience: Gemini's call
    expect(derivedAnswer(office, ['Agree', 'Disagree'], p, '2026-12')).toBeNull();
    expect(derivedAnswer('Are you a referral of a client?', yn, p, '2026-12')).toBeNull();
  });
  it('a degree held at or above the level meets it', () => {
    const ms = { ...p, education: [{ ...p.education[0]!, degree: 'MS', endDate: '2025-05' }] };
    expect(derivedAnswer(degree, yn, ms, '2026-12')).toBe('Yes');
    expect(derivedAnswer(degree.replace("Master's", "Bachelor's"), yn, { ...p, education: [{ ...p.education[0]!, endDate: '2026-05' }] }, '2026-12')).toBe('Yes');
    expect(derivedAnswer(degree, yn, { ...ms, education: [{ ...ms.education[0]!, endDate: '2026-12-15' }] }, '2026-12')).toBe('Yes'); // ends this month, a full date
  });
});

describe('standard questions', () => {
  it('"Have you been employed by Bloomberg?" and "What is your desired salary?" (live Avature, ADP)', () => {
    expect(standardKey('Have you been employed by Bloomberg? This includes full-time, temporary/contract and internship positions.')).toBe('previouslyEmployed');
    expect(standardKey('Have you been employed by a government agency?')).toBeNull();
    expect(standardKey('What is your desired salary?')).toBe('desiredSalary');
    expect(standardKey('What is your current salary?')).toBeNull();
  });
});
