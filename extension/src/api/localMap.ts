import type { FieldDescriptor, ProfileKey } from '@wf/shared';

// The labels every application asks, read without the mapping server: used only when it cannot be reached, so a fill
// still gets the basics. Anything not listed here stays unmapped (highlighted, or asked of Gemini).
// [key, label, section it must sit in]
const RULES: Array<[ProfileKey, RegExp, RegExp?]> = [
  ['email', /\be-?mail\b/i],
  ['preferredName', /\b(preferred|chosen|nick)\s*name\b/i],
  ['firstName', /\b(first|given|fore)\s*name\b/i],
  ['lastName', /\b(last|family)\s*name\b|\bsurname\b/i],
  ['phone', /\b(phone|mobile|cell|telephone)\b(?!.*\b(type|ext(ension)?|code)\b)/i],
  ['addressLine2', /\baddress\s*(line\s*)?2\b|\b(apt|apartment|suite|unit)\b/i],
  ['addressLine1', /\baddress\s*(line\s*)?1\b|\bstreet\b|^(home\s+|mailing\s+)?address$/i],
  ['postalCode', /\b(zip|postal|post\s*code|postcode)\b/i],
  ['city', /\b(city|town)\b/i],
  ['state', /^(state|province|region)\b|\bstate\s*\/\s*province\b/i],
  ['country', /^country\b|\bcountry of residence\b/i],
  ['linkedinUrl', /linked\s*in/i],
  ['githubUrl', /git\s*hub/i],
  ['websiteUrl', /\b(website|portfolio|personal (site|url))\b/i],
  ['resumeFile', /r[eé]sum[eé]|\bcv\b/i],
  // Work and education rows: only inside a section that names them.
  ['work.title', /\b(job\s+)?title\b|\bposition\b/i, /experience|employment|work/i],
  ['work.company', /\b(company|employer|organi[sz]ation)\b/i, /experience|employment|work/i],
  ['edu.school', /\b(school|university|college|institution)\b/i, /education/i],
  ['edu.degree', /\bdegree\b/i, /education/i],
  ['edu.fieldOfStudy', /\b(major|field of study|discipline)\b/i, /education/i],
  ['edu.gpa', /\bgpa\b|grade point/i, /education/i],
];

/** The profile key a label plainly names, or null. A file box can only be the resume; the resume only a file box. */
export function localKey(f: FieldDescriptor): ProfileKey | null {
  const rule = RULES.find(([key, label, section]) => label.test(f.label) && (!section || section.test(f.section ?? ''))
    && (key === 'resumeFile') === (f.kind === 'file'));
  return rule?.[0] ?? null;
}
