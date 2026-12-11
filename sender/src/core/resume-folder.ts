// A folder of resume PDFs on the machine the sender runs on (RESUME_FOLDER), for the owner to pick from
// on the review page instead of uploading the file by hand. It only reads. The picked file then goes
// through exactly the same checks, storage and content hash as an upload (core/attachment.ts, service
// attachFile), so the approval still covers the exact bytes and a change withdraws it.
//
// Nothing here chooses a file: the owner presses a button for one name. A name is never a path.
import { constants } from 'node:fs';
import { lstat, open, readdir } from 'node:fs/promises';
import { join } from 'node:path';

import { AttachmentRefused, isSafePdfName, MAX_ATTACHMENT_BYTES } from './attachment.ts';

export type ResumeFile = { name: string; size: number; modified: Date };

/** `unreadable`: the folder is set but cannot be read (missing, no permission, not a folder). */
export type ResumeListing = { files: ResumeFile[]; unreadable: boolean };

/** More than this and the list stops being something to choose from. The newest are shown. */
export const MAX_LISTED_RESUMES = 50;

/**
 * The PDFs directly in the folder that the sender would accept: a safe name, a regular file (not a link,
 * not a folder), 1 byte to 2 MiB. Everything else is left out without comment. Newest first.
 */
export const listResumeFolder = async (folder: string): Promise<ResumeListing> => {
  let names: string[];

  try {
    names = await readdir(folder);
  } catch {
    return { files: [], unreadable: true };
  }

  const found: ResumeFile[] = [];

  for (const name of names) {
    if (!isSafePdfName(name)) continue;

    // lstat: a link to a file somewhere else is not a regular file here, so it is not offered.
    const stat = await lstat(join(folder, name)).catch(() => null);

    if (!stat?.isFile() || stat.size < 1 || stat.size > MAX_ATTACHMENT_BYTES) continue;

    found.push({ name, size: stat.size, modified: stat.mtime });
  }

  found.sort((a, b) => b.modified.getTime() - a.modified.getTime() || a.name.localeCompare(b.name));

  return { files: found.slice(0, MAX_LISTED_RESUMES), unreadable: false };
};

/**
 * The bytes of one file in the folder, by name. Refused as an `AttachmentRefused` (the same answers an
 * upload gets) when the name is not a safe PDF name, the file is gone, is not a regular file or is too
 * large. The file is opened without following a link and checked on the open handle, so swapping it for
 * a link between a check and the read does nothing. Whether it is really a PDF is checked afterwards by
 * the same code as for an upload.
 */
export const readResumeFile = async (folder: string, name: string): Promise<{ filename: string; content: Buffer }> => {
  if (!isSafePdfName(name)) throw new AttachmentRefused('bad_name');

  const handle = await open(join(folder, name), constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0)).catch(() => null);

  if (!handle) throw new AttachmentRefused('missing');

  try {
    const stat = await handle.stat();

    if (!stat.isFile() || stat.size < 1) throw new AttachmentRefused('missing');
    if (stat.size > MAX_ATTACHMENT_BYTES) throw new AttachmentRefused('too_large');

    const content = await handle.readFile();

    // The file grew while it was read.
    if (content.length > MAX_ATTACHMENT_BYTES) throw new AttachmentRefused('too_large');

    return { filename: name, content };
  } finally {
    await handle.close();
  }
};
