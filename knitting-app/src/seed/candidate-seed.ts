type RoleSet = 'BACKEND' | 'SOFTWARE' | 'FULL_STACK' | 'AI';

const SKILLS: [name: string, category: string, roleSets: RoleSet[]][] = [
  ['JavaScript', 'LANGUAGES', ['BACKEND', 'FULL_STACK', 'SOFTWARE']],
  ['TypeScript', 'LANGUAGES', ['BACKEND', 'FULL_STACK', 'SOFTWARE']],
  ['Python', 'LANGUAGES', ['SOFTWARE', 'AI']],
  ['SQL', 'LANGUAGES', ['SOFTWARE']],
  ['Node.js', 'BACKEND', ['BACKEND', 'FULL_STACK']],
  ['Express.js', 'BACKEND', ['BACKEND', 'FULL_STACK']],
  ['NestJS', 'BACKEND', ['BACKEND', 'FULL_STACK']],
  ['REST APIs', 'BACKEND', ['AI']],
  ['GraphQL', 'BACKEND', []],
  ['FastAPI', 'BACKEND', ['AI']],
  ['Prisma', 'BACKEND', []],
  ['TypeORM', 'BACKEND', []],
  ['React', 'FRONTEND', ['FULL_STACK']],
  ['Next.js', 'FRONTEND', ['FULL_STACK']],
  ['HTML5', 'FRONTEND', ['FULL_STACK']],
  ['CSS3', 'FRONTEND', ['FULL_STACK']],
  ['Tailwind CSS', 'FRONTEND', ['FULL_STACK']],
  ['PostgreSQL', 'DATABASES', ['BACKEND', 'FULL_STACK']],
  ['MongoDB', 'DATABASES', ['BACKEND', 'FULL_STACK']],
  ['MySQL', 'DATABASES', []],
  ['Redis', 'DATABASES', []],
  ['AWS', 'CLOUD_DEVOPS', ['BACKEND', 'FULL_STACK']],
  ['Docker', 'CLOUD_DEVOPS', ['BACKEND', 'FULL_STACK', 'AI']],
  ['Kubernetes', 'CLOUD_DEVOPS', []],
  ['CI/CD', 'CLOUD_DEVOPS', []],
  ['Git', 'CLOUD_DEVOPS', []],
  ['Linux', 'CLOUD_DEVOPS', []],
  ['Nginx', 'CLOUD_DEVOPS', []],
  ['PM2', 'CLOUD_DEVOPS', []],
  ['Vercel', 'CLOUD_DEVOPS', []],
  ['WebSockets', 'REALTIME_MEDIA', []],
  ['WebRTC', 'REALTIME_MEDIA', []],
  ['Video streaming', 'REALTIME_MEDIA', []],
  ['HLS', 'REALTIME_MEDIA', []],
  ['Adaptive bitrate streaming', 'REALTIME_MEDIA', []],
  ['Generative AI', 'AI_GENAI', []],
  ['LLM application development', 'AI_GENAI', ['AI']],
  ['AI agents and agentic workflows', 'AI_GENAI', ['AI']],
  ['Prompt engineering', 'AI_GENAI', []],
  ['Python for AI', 'AI_GENAI', ['AI']],
  ['Backend architecture', 'ENGINEERING_PRACTICES', []],
  ['API design', 'ENGINEERING_PRACTICES', ['BACKEND', 'FULL_STACK']],
  ['Debugging', 'ENGINEERING_PRACTICES', ['SOFTWARE']],
  ['System design', 'ENGINEERING_PRACTICES', ['BACKEND', 'FULL_STACK', 'SOFTWARE']],
  ['Load testing', 'ENGINEERING_PRACTICES', ['BACKEND', 'FULL_STACK']],
  ['Integration testing', 'ENGINEERING_PRACTICES', ['BACKEND', 'FULL_STACK', 'SOFTWARE']],
  ['Claude', 'AI_TOOLS', []],
  ['Claude Code', 'AI_TOOLS', []],
  ['Cursor', 'AI_TOOLS', []],
  ['OpenAI Codex', 'AI_TOOLS', []],
  ['Gemini', 'AI_TOOLS', []],
];

const LEARNING_SKILLS = new Set(['Redis']);

export const buildSkillSeed = (profileId: string) =>
  SKILLS.map(([name, category, roleSets]) => ({
    name,
    category,
    roleSets,
    profileId,
    level: LEARNING_SKILLS.has(name) ? 'LEARNING' : 'NEEDS_CONFIRMATION',
    isLearning: LEARNING_SKILLS.has(name),
    showOnProfile: true,
    approvedForOutreach: false,
  }));

export const PROFILE_SEED = {
  name: 'My candidate profile',
  targetRoles: ['BACKEND', 'SOFTWARE', 'FULL_STACK', 'AI'],
  targetMarkets: ['INDIA', 'INTERNATIONAL_REMOTE'],
  approvedForOutreach: false,
};

export const buildProjectSeed = (profileId: string) => ({
  name: 'IncidentOps Copilot',
  profileId,
  projectLink: {
    primaryLinkUrl: 'https://github.com/ft-kumarsatyam/incidentops-copilot',
    primaryLinkLabel: 'GitHub',
  },
  approvedForOutreach: false,
});
