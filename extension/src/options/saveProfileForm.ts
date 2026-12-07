import { getCertProofs, saveCertProofs, saveProfile } from '../storage/store';
import { readCertProofs, readProfileForm } from './profileForm';

/** Saves the profile form (Profile page or popup) as reviewed. Returns the line to show the user. */
export async function saveProfileForm(root: HTMLElement): Promise<string> {
  const data = readProfileForm(root);
  if (!data.firstName && !data.lastName && !data.email) return 'Add at least your name or email before saving.';
  try {
    await saveCertProofs(await readCertProofs(root, await getCertProofs()));
    await saveProfile({ ...data, reviewed: true });
    return 'Saved. Auto-fill is ready.';
  } catch (e) {
    return `Could not save: ${e instanceof Error ? e.message : String(e)}`;
  }
}
