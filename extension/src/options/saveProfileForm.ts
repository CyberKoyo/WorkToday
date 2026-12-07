import { getCertProofs, saveCertProofs, saveProfile } from '../storage/store';
import { readCertProofs, readProfileForm } from './profileForm';

/** Saves the profile form (Profile page or popup) as reviewed. Returns the line to show the user, and whether it saved. */
export async function saveProfileForm(root: HTMLElement): Promise<{ ok: boolean; text: string }> {
  const data = readProfileForm(root);
  if (!data.firstName && !data.lastName && !data.email) return { ok: false, text: 'Add at least your name or email before saving.' };
  try {
    await saveCertProofs(await readCertProofs(root, await getCertProofs()));
    await saveProfile({ ...data, reviewed: true });
    return { ok: true, text: 'Saved. Auto-fill is ready.' };
  } catch (e) {
    return { ok: false, text: `Could not save: ${e instanceof Error ? e.message : String(e)}` };
  }
}
