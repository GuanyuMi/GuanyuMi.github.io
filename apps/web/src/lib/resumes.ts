import type { ResumeData } from '@portfolio/resume-schema';

// The snapshot is fetched and validated against the schema at build time
// (vite.config.ts), so the browser bundle ships the data without the validator.
export const publishedResume: ResumeData = __RESUME_SNAPSHOT__;
