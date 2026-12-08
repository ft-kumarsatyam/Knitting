// CSV import, including LinkedIn's own "Connections" export. Pure, so a front component
// can read the header and build the column mapping without a server call.
import { cleanLine, toIsoDate } from 'src/discovery/text';
import { type Candidate, type CsvField, type CsvInput, type CsvMapping } from 'src/discovery/types';
import { linkedInKind, webLink } from 'src/discovery/urls';

export const MAX_CSV_CHARACTERS = 2_000_000;
export const MAX_CSV_ROWS = 5000;

export const parseCsv = (text: string, delimiter = ','): string[][] => {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;

  const endCell = () => {
    row.push(cell);
    cell = '';
  };
  const endRow = () => {
    endCell();
    if (row.some((value) => value.trim() !== '')) rows.push(row);
    row = [];
  };

  for (let at = 0; at < text.length; at++) {
    const character = text[at];

    if (quoted) {
      if (character !== '"') cell += character;
      else if (text[at + 1] === '"') cell += text[++at];
      else quoted = false;
    } else if (character === '"' && cell === '') {
      quoted = true;
    } else if (character === delimiter) {
      endCell();
    } else if (character === '\n' || character === '\r') {
      if (character === '\r' && text[at + 1] === '\n') at++;
      endRow();
    } else {
      cell += character;
    }
  }

  if (quoted) throw new Error('The file has a quote that is never closed.');

  endRow();

  return rows;
};

const headerName = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

const KNOWN_HEADERS: Record<string, CsvField> = {
  'company': 'companyName',
  'company name': 'companyName',
  'organisation': 'companyName',
  'organization': 'companyName',
  'website': 'companyWebsite',
  'company website': 'companyWebsite',
  'domain': 'companyWebsite',
  'name': 'fullName',
  'full name': 'fullName',
  'first name': 'firstName',
  'last name': 'lastName',
  'surname': 'lastName',
  'position': 'position',
  'title': 'position',
  'role': 'position',
  'email': 'email',
  'email address': 'email',
  'linkedin': 'profileLink',
  'linkedin url': 'profileLink',
  'profile url': 'profileLink',
  'source': 'sourceLink',
  'source url': 'sourceLink',
  'source link': 'sourceLink',
  'url': 'sourceLink',
  'note': 'note',
  'notes': 'note',
  'connected on': 'connectedOn',
  'job title': 'jobTitle',
  'job url': 'jobLink',
  'job link': 'jobLink',
  'location': 'location',
};

const isLinkedInExport = (headers: string[]) => {
  const names = headers.map(headerName);

  return ['first name', 'last name', 'url', 'connected on'].every((name) => names.includes(name));
};

export const suggestMapping = (headers: string[]): CsvMapping => {
  const names = headers.map(headerName);
  const hasPersonName = names.some((name) => name === 'first name' || name === 'full name' || name === 'name');
  const taken = new Set<CsvField>();

  return Object.fromEntries(
    headers.map((header, at) => {
      let field = KNOWN_HEADERS[names[at]] ?? 'skip';

      if (names[at] === 'url' && isLinkedInExport(headers)) field = 'profileLink';
      // Beside a person's name, "job title" is that person's position, not a vacancy.
      if (names[at] === 'job title' && hasPersonName) field = 'position';
      if (taken.has(field)) field = 'skip';
      if (field !== 'skip') taken.add(field);

      return [header, field];
    }),
  );
};

export type CsvTable = {
  headers: string[];
  rows: string[][];
  // 1-based row number in the file of the header line, for evidence.
  headerRow: number;
  linkedInExport: boolean;
};

export const readCsv = (text: string): CsvTable => {
  if (text.length > MAX_CSV_CHARACTERS) throw new Error('The file is larger than 2 MB. Split it and import the parts.');

  const body = text.replace(/^\uFEFF/, '');
  const firstLines = body.split(/\r?\n/, 12);
  // LinkedIn writes a few lines of notes above the header, so look for the first line that names a known column.
  const headerLine = firstLines.findIndex((line) =>
    [',', ';', '\t'].some((delimiter) => {
      const cells = line.split(delimiter);

      return cells.length > 1 && cells.filter((cell) => headerName(cell) in KNOWN_HEADERS).length >= 2;
    }),
  );
  const start = Math.max(headerLine, 0);
  const line = firstLines[start] ?? '';
  const delimiter = [',', ';', '\t'].reduce((best, next) => (line.split(next).length > line.split(best).length ? next : best));
  const rest = body.split(/\r?\n/).slice(start).join('\n');
  const [headers, ...rows] = parseCsv(rest, delimiter);

  if (!headers || rows.length === 0) throw new Error('The file has no rows below its header.');
  if (rows.length > MAX_CSV_ROWS) throw new Error(`The file has more than ${MAX_CSV_ROWS} rows. Split it and import the parts.`);

  const names = headers.map((header, at) => cleanLine(header, 60) || `Column ${at + 1}`);

  if (new Set(names).size !== names.length) throw new Error('Two columns have the same name. Rename one and try again.');

  return { headers: names, rows, headerRow: start + 1, linkedInExport: isLinkedInExport(names) };
};

const splitName = (fullName: string) => {
  const parts = fullName.split(' ');
  const lastName = parts.length > 1 ? parts.pop()! : '';

  return { firstName: parts.join(' '), lastName };
};

export const csvCandidates = ({ fileName, text, mapping }: CsvInput, now: Date): Candidate[] => {
  const table = readCsv(text);
  const chosen = mapping ?? suggestMapping(table.headers);
  const file = cleanLine(fileName, 100) || 'a CSV file';

  return table.rows.map((cells, at): Candidate => {
    const value = (field: CsvField) => {
      const column = table.headers.findIndex((header) => chosen[header] === field);

      return column < 0 ? '' : cleanLine(cells[column], 500);
    };
    // The row number the owner sees when opening the file in a spreadsheet.
    const rowNumber = table.headerRow + at + 1;
    const { firstName, lastName } =
      value('firstName') || value('lastName')
        ? { firstName: value('firstName'), lastName: value('lastName') }
        : splitName(value('fullName'));
    const profileUrl = linkedInKind(value('profileLink')) === 'profile' ? webLink(value('profileLink')) : undefined;
    const sourceUrl = webLink(value('sourceLink')) ?? webLink(value('profileLink')) ?? webLink(value('jobLink')) ?? null;
    const connectedOn = value('connectedOn');
    const kind = table.linkedInExport ? 'LinkedIn connections export' : 'file';
    const details = [
      connectedOn && `connected on ${connectedOn}`,
      value('position') && `position "${value('position')}"`,
      value('note'),
    ]
      .filter(Boolean)
      .join(', ');
    const candidate: Candidate = {
      key: `csv:${rowNumber}`,
      origin: 'CSV',
      provenance: {
        sourceUrl,
        retrievedAt: toIsoDate(now.toISOString())!,
        evidence: cleanLine(`Imported from ${kind} ${file}, row ${rowNumber}${details ? `: ${details}` : ''}`, 300),
      },
    };

    if (value('companyName')) {
      candidate.company = { name: value('companyName'), website: value('companyWebsite') || undefined };
    }

    if (firstName || lastName) {
      candidate.person = { firstName, lastName, title: value('position') || undefined, profileUrl };
    }

    if (value('email')) {
      // A file does not prove an address works: it is saved unverified.
      candidate.email = { address: value('email'), source: 'USER_IMPORT' };
    }

    if (value('jobTitle')) {
      candidate.job = {
        title: value('jobTitle'),
        url: value('jobLink') || undefined,
        location: value('location') || undefined,
        remotePolicy: 'UNKNOWN',
        employmentType: 'UNKNOWN',
      };
    }

    return candidate;
  });
};
