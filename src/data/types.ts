export interface Profile {
  name: string;
  greeting: string;
  summary: string;
  cue: string;
}

export interface Paragraph {
  /** Optional bold opening sentence. */
  lead?: string;
  text: string;
}

export interface Fact {
  label: string;
  value: string;
}

export interface Job {
  title: string;
  company: string;
  location: string;
  /** "YYYY-MM" */
  start: string;
  /** "YYYY-MM", or null while it is the current role. */
  end: string | null;
  /** Accent colour for the card's edge, company name and tenure bar. */
  accent: string;
  summary: string;
  tags: string[];
}

export interface SkillLevel {
  name: string;
  level: string;
  /** 0-100, drives the bar width. */
  value: number;
}

export interface Project {
  name: string;
  where: string;
  featured?: boolean;
  summary: string;
  tags: string[];
  /** Optional live link; the project name becomes a link when set. */
  link?: string;
}

export interface Link {
  label: string;
  url: string;
}

interface Section {
  /** Name used in the depth meter and the panel eyebrow. */
  label: string;
  title: string;
}

export interface Portfolio {
  profile: Profile;
  about: Section & { paragraphs: Paragraph[]; facts: Fact[] };
  career: Section & { jobs: Job[] };
  skills: Section & { levels: SkillLevel[]; tags: string[] };
  projects: Section & { items: Project[] };
  contact: Section & { blurb: string; email: string; links: Link[] };
}
