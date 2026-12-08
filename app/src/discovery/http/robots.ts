// robots.txt, following RFC 9309: the most specific rule wins, and Allow wins a tie.

export const USER_AGENT_TOKEN = 'knittingdiscovery';

export type Robots = { isAllowed: (pathAndQuery: string) => boolean; crawlDelaySeconds?: number };

// "*" matches anything, "$" anchors the end. Written without a regular expression so a
// hostile robots.txt cannot make matching slow.
const matches = (pattern: string, path: string) => {
  const anchored = pattern.endsWith('$');
  const pieces = (anchored ? pattern.slice(0, -1) : pattern).split('*');
  let at = 0;

  for (const [index, piece] of pieces.entries()) {
    if (index === 0) {
      if (!path.startsWith(piece)) return false;
      at = piece.length;
    } else if (anchored && index === pieces.length - 1) {
      return path.endsWith(piece) && path.length - piece.length >= at;
    } else {
      const found = path.indexOf(piece, at);

      if (found < 0) return false;
      at = found + piece.length;
    }
  }

  return !anchored || at === path.length;
};

const UNRESERVED = /^[A-Za-z0-9._~-]$/;

const percent = (byte: number) => `%${byte.toString(16).padStart(2, '0').toUpperCase()}`;

// RFC 9309 section 2.2.2: rule and path are compared in one spelling. Plain letters, digits
// and "-._~" are never encoded; characters a link cannot carry as they are always are.
const normalizeEncoding = (value: string) =>
  value
    .replace(/[^\x21-\x7e]+|["'<>\\^`{|}]+/g, (run) => Array.from(new TextEncoder().encode(run), percent).join(''))
    .replace(/%([0-9a-f]{2})/gi, (_match, hex: string) => {
      const character = String.fromCharCode(parseInt(hex, 16));

      return UNRESERVED.test(character) ? character : `%${hex.toUpperCase()}`;
    });

export const parseRobots = (text: string): Robots => {
  const groups: { agents: string[]; rules: { allow: boolean; pattern: string }[]; delay?: number }[] = [];
  let collectingAgents = false;

  for (const line of text.split(/\r\n|\r|\n/)) {
    const [name, ...rest] = line.split('#')[0].split(':');
    const key = name.trim().toLowerCase();
    const value = rest.join(':').trim();

    if (key === 'user-agent') {
      if (!collectingAgents) groups.push({ agents: [], rules: [] });
      groups.at(-1)!.agents.push(value.toLowerCase());
      collectingAgents = true;
      continue;
    }

    const group = groups.at(-1);

    if (!group || !['allow', 'disallow', 'crawl-delay'].includes(key)) continue;

    collectingAgents = false;

    if (key === 'crawl-delay') {
      if (Number(value) > 0) group.delay = Number(value);
    } else if (value) {
      group.rules.push({ allow: key === 'allow', pattern: normalizeEncoding(value) });
    }
  }

  const named = groups.filter(({ agents }) => agents.includes(USER_AGENT_TOKEN));
  const chosen = named.length > 0 ? named : groups.filter(({ agents }) => agents.includes('*'));
  const rules = chosen.flatMap((group) => group.rules);

  return {
    crawlDelaySeconds: chosen.find(({ delay }) => delay !== undefined)?.delay,
    isAllowed: (requested) => {
      // "*" and "$" in a link are ordinary characters; a rule writes them encoded.
      const path = normalizeEncoding(requested).replaceAll('*', '%2A').replaceAll('$', '%24');
      const best = rules
        .filter(({ pattern }) => matches(pattern, path))
        .sort((a, b) => b.pattern.length - a.pattern.length || Number(b.allow) - Number(a.allow))[0];

      return best?.allow ?? true;
    },
  };
};
