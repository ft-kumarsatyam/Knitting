// The "Facts used" and "Evidence" texts on a draft. They are plain text, shown as they are on the
// record and on the sender's review page. No imports: the screens read them too.

const SECTIONS = {
  offered: 'Also given to Claude, not reported as used:',
  removed: 'Removed by you for this draft:',
};
// The server keeps these out of every redraft. Wording can change; ids do not.
const REMOVED_IDS = 'Kept out of redrafts:';

export type FactSections = { used: string[]; offered: string[]; removed: string[]; removedIds?: string[] };

const list = (items: string[]) => items.map((item) => `- ${item}`).join('\n');

export const formatFacts = ({ used, offered, removed, removedIds = [] }: FactSections): string =>
  [
    list(used),
    offered.length > 0 && `${SECTIONS.offered}\n${list(offered)}`,
    removed.length > 0 && `${SECTIONS.removed}\n${list(removed)}`,
    removedIds.length > 0 && `${REMOVED_IDS} ${removedIds.join(', ')}`,
  ]
    .filter(Boolean)
    .join('\n');

export const parseFacts = (text: string | null | undefined): FactSections => {
  const sections: FactSections = { used: [], offered: [], removed: [] };
  let current: 'used' | 'offered' | 'removed' = 'used';

  for (const line of (text ?? '').split('\n')) {
    if (line === SECTIONS.offered) current = 'offered';
    else if (line === SECTIONS.removed) current = 'removed';
    else if (line.startsWith(REMOVED_IDS)) sections.removedIds = line.slice(REMOVED_IDS.length).split(/[,\s]+/).filter(Boolean);
    else if (line.startsWith('- ')) sections[current].push(line.slice(2));
  }

  return sections;
};
