import { mkdirSync, mkdtempSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { AttachmentRefused, MAX_ATTACHMENT_BYTES } from '../../src/core/attachment.ts';
import { listResumeFolder, MAX_LISTED_RESUMES, readResumeFile } from '../../src/core/resume-folder.ts';
import { resumeFolder } from '../../src/config.ts';
import { pdf } from '../helpers/pdf.ts';

// The resume folder: the owner picks a PDF by name, and the sender reads only that one plain file.

let folder: string;
let elsewhere: string;

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'resumes-'));
  elsewhere = mkdtempSync(join(tmpdir(), 'elsewhere-'));
});

afterEach(() => {
  rmSync(folder, { recursive: true, force: true });
  rmSync(elsewhere, { recursive: true, force: true });
});

const refusedWith = async (run: () => Promise<unknown>) => {
  const error = await run().then(
    () => null,
    (caught: unknown) => caught,
  );

  expect(error).toBeInstanceOf(AttachmentRefused);

  return (error as AttachmentRefused).problem;
};

describe('listing the folder', () => {
  it('lists plain PDFs with safe names, newest first', async () => {
    writeFileSync(join(folder, 'Old-Resume.pdf'), pdf());
    writeFileSync(join(folder, 'New-Resume.pdf'), pdf());
    utimesSync(join(folder, 'Old-Resume.pdf'), new Date('2026-01-01'), new Date('2026-01-01'));
    utimesSync(join(folder, 'New-Resume.pdf'), new Date('2026-12-01'), new Date('2026-12-01'));

    const { files, unreadable } = await listResumeFolder(folder);

    expect(unreadable).toBe(false);
    expect(files.map((file) => file.name)).toEqual(['New-Resume.pdf', 'Old-Resume.pdf']);
    expect(files[0]!.size).toBe(pdf().length);
  });

  it('leaves out everything the sender would refuse or should not touch', async () => {
    writeFileSync(join(folder, 'Good.pdf'), pdf());
    writeFileSync(join(folder, 'notes.txt'), 'x');
    writeFileSync(join(folder, 'Bad"name.pdf'), pdf());
    writeFileSync(join(folder, '.hidden.pdf'), pdf());
    writeFileSync(join(folder, 'Empty.pdf'), '');
    writeFileSync(join(folder, 'Huge.pdf'), Buffer.alloc(MAX_ATTACHMENT_BYTES + 1));
    mkdirSync(join(folder, 'Folder.pdf'));
    writeFileSync(join(elsewhere, 'Secret.pdf'), pdf());
    symlinkSync(join(elsewhere, 'Secret.pdf'), join(folder, 'Linked.pdf'));

    expect((await listResumeFolder(folder)).files.map((file) => file.name)).toEqual(['Good.pdf']);
  });

  it('does not look inside folders', async () => {
    mkdirSync(join(folder, 'inner'));
    writeFileSync(join(folder, 'inner', 'Inner.pdf'), pdf());

    expect((await listResumeFolder(folder)).files).toEqual([]);
  });

  it('shows at most the newest fifty', async () => {
    for (let at = 0; at < MAX_LISTED_RESUMES + 5; at += 1) {
      const name = join(folder, `Resume-${String(at).padStart(3, '0')}.pdf`);

      writeFileSync(name, pdf());
      utimesSync(name, new Date(2026, 0, 1 + at), new Date(2026, 0, 1 + at));
    }

    const { files } = await listResumeFolder(folder);

    expect(files).toHaveLength(MAX_LISTED_RESUMES);
    expect(files[0]!.name).toBe(`Resume-${String(MAX_LISTED_RESUMES + 4).padStart(3, '0')}.pdf`);
  });

  it('says so when the folder cannot be read, and for a file given as the folder', async () => {
    expect(await listResumeFolder(join(folder, 'missing'))).toEqual({ files: [], unreadable: true });

    writeFileSync(join(folder, 'File.pdf'), pdf());

    expect(await listResumeFolder(join(folder, 'File.pdf'))).toEqual({ files: [], unreadable: true });
  });
});

describe('reading one file', () => {
  it('returns the name and the exact bytes', async () => {
    const bytes = pdf('', 'BT (Asha Rao) Tj ET');

    writeFileSync(join(folder, 'Asha-Rao.pdf'), bytes);

    const file = await readResumeFile(folder, 'Asha-Rao.pdf');

    expect(file.filename).toBe('Asha-Rao.pdf');
    expect(file.content.equals(bytes)).toBe(true);
  });

  it.each([
    ['a path up a level', '../Secret.pdf'],
    ['an absolute path', '/etc/passwd.pdf'],
    ['a subfolder', 'inner/Inner.pdf'],
    ['a backslash path', '..\\Secret.pdf'],
    ['a name that is not a PDF', 'notes.txt'],
    ['a hidden file', '.hidden.pdf'],
    ['a double dot', 'a..b.pdf'],
    ['a quote', 'a"b.pdf'],
    ['nothing', ''],
    ['a null byte', 'a\u0000.pdf'],
  ])('refuses %s as a bad name, without touching the disk', async (_label, name) => {
    writeFileSync(join(elsewhere, 'Secret.pdf'), pdf());

    expect(await refusedWith(() => readResumeFile(folder, name))).toBe('bad_name');
  });

  it('refuses a file that is not there', async () => {
    expect(await refusedWith(() => readResumeFile(folder, 'Gone.pdf'))).toBe('missing');
  });

  it('refuses a link, even to a real PDF, and a folder named like one', async () => {
    writeFileSync(join(elsewhere, 'Secret.pdf'), pdf());
    symlinkSync(join(elsewhere, 'Secret.pdf'), join(folder, 'Linked.pdf'));
    mkdirSync(join(folder, 'Folder.pdf'));

    expect(await refusedWith(() => readResumeFile(folder, 'Linked.pdf'))).toBe('missing');
    expect(await refusedWith(() => readResumeFile(folder, 'Folder.pdf'))).toBe('missing');
  });

  it('refuses an empty file and one over the size limit', async () => {
    writeFileSync(join(folder, 'Empty.pdf'), '');
    writeFileSync(join(folder, 'Huge.pdf'), Buffer.alloc(MAX_ATTACHMENT_BYTES + 1));

    expect(await refusedWith(() => readResumeFile(folder, 'Empty.pdf'))).toBe('missing');
    expect(await refusedWith(() => readResumeFile(folder, 'Huge.pdf'))).toBe('too_large');
  });

  it('does not decide whether the bytes are a PDF: the same checks as an upload do that afterwards', async () => {
    writeFileSync(join(folder, 'Fake.pdf'), 'not really a pdf, but long enough');

    expect((await readResumeFile(folder, 'Fake.pdf')).content.toString()).toContain('not really');
  });
});

describe('the RESUME_FOLDER setting', () => {
  it('is off when unset or blank', () => {
    expect(resumeFolder(undefined)).toBeNull();
    expect(resumeFolder('')).toBeNull();
    expect(resumeFolder('   ')).toBeNull();
  });

  it('takes an absolute path and tidies it', () => {
    expect(resumeFolder('/Users/me/Resumes/')).toBe('/Users/me/Resumes');
    expect(resumeFolder(' /Users/me/Resumes ')).toBe('/Users/me/Resumes');
    expect(resumeFolder('/Users/me/../me/Resumes')).toBe('/Users/me/Resumes');
  });

  it.each(['~/Resumes', 'Resumes', './Resumes', '../Resumes'])('refuses a path that is not absolute: %s', (value) => {
    expect(() => resumeFolder(value)).toThrow('absolute path');
  });
});
