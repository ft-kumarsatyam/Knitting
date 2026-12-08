import { readFileSync, writeFileSync, readdirSync, rmSync, cpSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const SERVER = '/app/packages/twenty-server/dist';
const FRONT = join(SERVER, 'front');
const NAME = /(?<![A-Za-z_])Twenty(?![A-Za-z_]|\.com)/g;
// Protocol headers other software depends on, and legal agreement documents.
const KEEP = /X-Twenty|Twenty-Marketplace|Twenty-DPA/;
const DOCS = /https:\/\/docs\.twenty\.com/g;
// Screen copy that reads as the upstream product's marketing.
const COPY = new Map([
  ['Move work forward across teams and agents', 'Your job search, stitched together'],
  ['Welcome to your workspace', 'Welcome to Knitting'],
]);

let changed = 0;
const rewrite = (file, transform) => {
  const before = readFileSync(file, 'utf8');
  const after = transform(before);
  if (after !== before) {
    writeFileSync(file, after);
    changed += 1;
  }
};

const walk = (directory) =>
  readdirSync(directory, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? walk(join(directory, entry.name)) : [join(directory, entry.name)],
  );

// Compiled translation catalogs: change message values, never the lookup keys.
const CATALOG = /JSON\.parse\((`(?:\\.|[^`\\])*`|"(?:\\.|[^"\\])*")\)/;
const rename = (value) =>
  typeof value === 'string'
    ? (COPY.get(value) ?? value.replace(NAME, 'Knitting'))
    : Array.isArray(value)
      ? value.map(rename)
      : value;
const rewriteCatalog = (source) =>
  source.replace(CATALOG, (match, literal) => {
    // The literal comes from the pinned upstream image and has no substitutions.
    const messages = JSON.parse(new Function(`return ${literal}`)());
    for (const [key, value] of Object.entries(messages)) {
      if (!KEEP.test(JSON.stringify(value))) messages[key] = rename(value);
    }
    return `JSON.parse(${JSON.stringify(JSON.stringify(messages))})`;
  });

for (const file of walk(join(FRONT, 'assets')).filter((name) => name.endsWith('.js'))) {
  rewrite(file, (source) => {
    const isCatalog = /\/(?:[a-z]{2}-(?:[A-Z]{2}|Cyrl|Latn)|en|pseudo-en)-[^/]+\.js$/.test(file) && CATALOG.test(source);
    if (isCatalog) return rewriteCatalog(source).replace(DOCS, '/knitting-help.html#');
    return source
      .replace(DOCS, '/knitting-help.html#')
      .replaceAll('Twenty CLI', 'Knitting CLI')
      .replace('server:{name:"twenty",', 'server:{name:"knitting",')
      .replace(/(["'`])Twenty\1/g, '$1Knitting$1')
      .replaceAll(
        'https://twentyhq.github.io/placeholder-images/workspaces/twenty-logo.png',
        readFileSync('/tmp/brand/default-logo.txt', 'utf8').trim(),
      );
  });
}

for (const file of walk(SERVER).filter((name) => name.endsWith('.js'))) {
  if (file.startsWith(FRONT) || file.includes('/dpa/')) continue;
  // Files under the upstream commercial licence may not be modified: leave them as shipped.
  if (readFileSync(file, 'utf8').includes('@license Enterprise')) continue;
  if (file.includes('/locales/generated/')) {
    rewrite(file, rewriteCatalog);
    continue;
  }
  rewrite(file, (source) =>
    source
      .split('\n')
      .map((line) => (KEEP.test(line) ? line : line.replace(NAME, 'Knitting')))
      .join('\n'),
  );
}

// Start on the Knitting overview rather than the first record list.
const homeModule = walk(join(FRONT, 'assets')).find((name) => /useDefaultHomePagePath-[^/]*\.js$/.test(name));
const HOME_LOOP = /\{for\(const (\w+) of (\w+)\)\{if\(\1\.type===(\w+)\.FOLDER/;
if (!homeModule || !HOME_LOOP.test(readFileSync(homeModule, 'utf8'))) throw new Error('home page logic changed upstream');
rewrite(homeModule, (source) =>
  source.replace(
    HOME_LOOP,
    (loop, item, items, types) =>
      `{const overview=${items}.find((x)=>x.type===${types}.PAGE_LAYOUT&&x.name==="Overview"&&x.pageLayoutId);` +
      `if(overview)return"/page/"+overview.pageLayoutId;${loop.slice(1)}`,
  ),
);

rewrite(join(FRONT, 'index.html'), (html) =>
  html
    .replace(/\s*<meta\s+(?:property="og:image"|name="twitter:image")\s+content="[^"]*"\s*\/?>/g, '')
    .replaceAll('content="Twenty"', 'content="Knitting"')
    .replace('<title>Twenty</title>', '<title>Knitting</title>')
    .replace('</head>', '<link rel="stylesheet" href="/knitting.css" />\n  </head>'),
);
for (const file of ['knitting.css', 'knitting-help.html']) cpSync(`/tmp/brand/${file}`, join(FRONT, file));
rewrite(join(FRONT, 'manifest.json'), (json) => json.replace(NAME, 'Knitting'));
cpSync('/tmp/brand/icons', join(FRONT, 'images/icons'), { recursive: true });
cpSync('/tmp/brand/logo.svg', join(FRONT, 'images/integrations/twenty-logo.svg'));

// Startup: no analytics database, and no demo workspace or demo logins.
// Only the all-in-one image has these files (it starts with /init); the production image does not.
if (existsSync('/init')) {
  rewrite('/etc/s6-overlay/scripts/init-db.sh', (script) => {
    const without = (text, from, to) => {
      const start = text.indexOf(from);
      const end = to ? text.indexOf(to, start) : text.length;
      if (start < 0 || end < 0) throw new Error(`startup script changed upstream: ${from}`);
      return text.slice(0, start) + text.slice(end);
    };
    const noClickhouse = without(script, 'step_start "Running ClickHouse migrations"', 'has_schema=');
    return without(noClickhouse, '# Only seed on first boot');
  });
  for (const path of [
    '/etc/s6-overlay/s6-rc.d/user/contents.d/clickhouse',
    '/etc/s6-overlay/s6-rc.d/init-db/dependencies.d/clickhouse',
  ]) {
    if (!existsSync(path)) throw new Error(`startup layout changed upstream: ${path}`);
    rmSync(path);
  }
}

console.log(`rebranded ${changed} files`);
