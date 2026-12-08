/**
 * A small, well-formed PDF for tests. `extra` goes into the object section (outside any stream);
 * `stream` is the data of one stream object (where compressed bytes would be).
 */
export const pdf = (extra = '', stream = ''): Buffer =>
  Buffer.from(
    `%PDF-1.7\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n${extra}` +
      `3 0 obj\n<< /Length ${stream.length} >>\nstream\n${stream}\nendstream\nendobj\n` +
      'trailer\n<< /Root 1 0 R >>\nstartxref\n0\n%%EOF\n',
    'latin1',
  );

/** A well-formed PDF whose bytes depend on `label` (for replacing one file with another). */
export const otherPdf = (label: string): Buffer => pdf('', `BT (${label}) Tj ET`);
