const PROJECT_NAME = 'demo-test';

export async function clearAuth() {
  const deleteURL = `http://127.0.0.1:9099/emulator/v1/projects/${PROJECT_NAME}/accounts`;
  return fetch(deleteURL, { method: 'DELETE' });
}

export async function clearFirestore() {
  const deleteURL = `http://127.0.0.1:8080/emulator/v1/projects/${PROJECT_NAME}/databases/(default)/documents`;
  return fetch(deleteURL, { method: 'DELETE' });
}

export const GARDEN_INDEXED = 'indexed';

/**
 * Checks whether a garden is in the listed gardens file (the map's garden index): from the Storage
 * emulator for the demo project, otherwise from the `FIREBASE_STORAGE_BUCKET` bucket.
 *
 * Meant to be polled: a missing, unreadable or outdated file is not an error, because a later
 * regeneration may still fix it. Only a missing configuration throws.
 *
 * @returns {@link GARDEN_INDEXED}, or the reason why the garden is not (yet) found
 */
export async function getGardenIndexStatus({
  useDemoProject,
  gardenId
}: {
  useDemoProject: boolean;
  gardenId: string;
}): Promise<string> {
  let origin: string;
  let bucket: string;
  if (useDemoProject) {
    origin = 'http://127.0.0.1:9199';
    bucket = `${PROJECT_NAME}.appspot.com`;
  } else {
    if (!process.env.FIREBASE_STORAGE_BUCKET) {
      throw new Error('FIREBASE_STORAGE_BUCKET must be set to read the listed gardens file');
    }
    origin = 'https://firebasestorage.googleapis.com';
    bucket = process.env.FIREBASE_STORAGE_BUCKET;
  }
  const url = `${origin}/v0/b/${bucket}/o/${encodeURIComponent('gardens-agg/listed-public.json')}?alt=media`;
  try {
    const response = await fetch(url);
    if (!response.ok) {
      return `fetching the listed gardens file failed with status ${response.status}`;
    }
    const file = (await response.json()) as { gardens?: unknown };
    if (!Array.isArray(file?.gardens)) {
      return 'the listed gardens file has no gardens list';
    }
    const isIndexed = file.gardens.some((row) => Array.isArray(row) && row[0] === gardenId);
    return isIndexed
      ? GARDEN_INDEXED
      : `the garden is not among the ${file.gardens.length} gardens in the listed gardens file`;
  } catch (e) {
    return `reading the listed gardens file failed: ${e instanceof Error ? e.message : String(e)}`;
  }
}
