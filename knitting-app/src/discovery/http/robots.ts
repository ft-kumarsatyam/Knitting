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

export const parseRobots = (text: string): Robots => {
  const groups: { agents: string[]; rules: { allow: boolean; pattern: string }[]; delay?: number }[] = [];
  let collectingAgents = false;

  for (const line of text.split(/\r?\n/).slice(0, 2000)) {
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
      group.rules.push({ allow: key === 'allow', pattern: value.slice(0, 500) });
    }
  }

  const named = groups.filter(({ agents }) => agents.includes(USER_AGENT_TOKEN));
  const chosen = named.length > 0 ? named : groups.filter(({ agents }) => agents.includes('*'));
  const rules = chosen.flatMap((group) => group.rules);

  return {
    crawlDelaySeconds: chosen.find(({ delay }) => delay !== undefined)?.delay,
    isAllowed: (path) => {
      const best = rules
        .filter(({ pattern }) => matches(pattern, path))
        .sort((a, b) => b.pattern.length - a.pattern.length || Number(b.allow) - Number(a.allow))[0];

      return best?.allow ?? true;
    },
  };
};
