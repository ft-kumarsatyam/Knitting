// Records as the CRM returns them. Every field may be missing: missing is unknown, never a plus.
export type SkillRecord = {
  name?: string | null;
  level?: string | null;
  isLearning?: boolean | null;
  showOnProfile?: boolean | null;
  approvedForOutreach?: boolean | null;
};

export type WorkRecord = {
  name?: string | null;
  description?: string | null;
  outcomes?: string | null;
  approvedForOutreach?: boolean | null;
};

export type ProfileRecord = {
  targetRoles?: string[] | null;
  targetMarkets?: string[] | null;
  targetSeniority?: string | null;
  approvedForOutreach?: boolean | null;
};

// The CRM holds no resume text today, so the app does not supply this.
export type ResumeInput = { text: string; pages: number; approvedForOutreach: boolean };

export type Candidate = {
  profiles: ProfileRecord[];
  skills: SkillRecord[];
  // Experiences and projects.
  work: WorkRecord[];
  resume?: ResumeInput;
};

export type JobRecord = {
  name?: string | null;
  description?: string | null;
  skills?: string[] | null;
  seniority?: string | null;
  location?: string | null;
  remotePolicy?: string | null;
  listingState?: string | null;
};

// "unknown": there was nothing to judge, so no points. "partial": only part could be judged.
export type Component = {
  key: string;
  label: string;
  points: number;
  max: number;
  assessed: number;
  status: 'assessed' | 'partial' | 'unknown';
  explanation: string;
};

export type Score = { rulesVersion: string; score: number; assessedPoints: number; components: Component[] };

export const component = (
  key: string,
  label: string,
  max: number,
  points: number,
  assessed: number,
  explanation: string,
): Component => ({
  key,
  label,
  max,
  points: Math.round(points * 10) / 10,
  assessed,
  status: assessed === 0 ? 'unknown' : assessed < max ? 'partial' : 'assessed',
  explanation,
});

export const total = (rulesVersion: string, components: Component[]): Score => ({
  rulesVersion,
  components,
  score: Math.round(components.reduce((sum, part) => sum + part.points, 0)),
  assessedPoints: components.reduce((sum, part) => sum + part.assessed, 0),
});
