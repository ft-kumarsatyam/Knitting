// The "Facts used" and "Evidence" texts on a draft. They are plain text, shown as they are on the
// record and on the sender's review page. No imports: the screens read them too.

const SECTIONS = {
  offered: 'Also given to Claude, not reported as used:',
  removed: 'Removed by you for this draft:',
};

export type FactSections = { used: string[]; offered: string[]; removed: string[] };

const list = (items: string[]) => items.map((item) => `- ${item}`).join('\n');

export const formatFacts = ({ used, offered, removed }: FactSections): string =>
  [
    list(used),
    offered.length > 0 && `${SECTIONS.offered}\n${list(offered)}`,
    removed.length > 0 && `${SECTIONS.removed}\n${list(removed)}`,
  ]
    .filter(Boolean)
    .join('\n');

export const parseFacts = (text: string | null | undefined): FactSections => {
  const sections: FactSections = { used: [], offered: [], removed: [] };
  let current: keyof FactSections = 'used';

  for (const line of (text ?? '').split('\n')) {
    if (line === SECTIONS.offered) current = 'offered';
    else if (line === SECTIONS.removed) current = 'removed';
    else if (line.startsWith('- ')) sections[current].push(line.slice(2));
  }

  return sections;
};
