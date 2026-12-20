import { ArrowUpRight } from 'lucide-react';
import type { ResumeData } from '@portfolio/resume-schema';

const isOngoing = (end: string) => end.toLowerCase() === 'present';
const MONTH = new Intl.DateTimeFormat('en-US', { month: 'short', timeZone: 'UTC' });

// "2026-08" → "Aug 2026"; plain years and words such as "Present" pass through.
function formatDate(value: string) {
  const [year, month] = value.split(/[-./]/);
  if (!month || !/^\d{4}$/.test(year)) return value;
  return `${MONTH.format(new Date(Date.UTC(Number(year), Number(month) - 1)))} ${year}`;
}
const formatRange = (start?: string, end?: string) =>
  [start, end].filter((value): value is string => !!value).map(formatDate).join(' – ');

function Points({ items }: { items?: string[] }) {
  return items?.length ? <ul>{items.map((text) => <li key={text}>{text}</li>)}</ul> : null;
}

export function ResumeContent({ resume }: { resume: ResumeData }) {
  return <div className="paper">
    <div>
      <section>
        <h2 className="label">Experience</h2>
        {resume.experience.map((job, jobIndex) => <article key={`${job.position}-${job.startDate}`}>
          <div className="job">
            <h3>{job.position}</h3>
            <time className={isOngoing(job.endDate) ? 'ongoing' : undefined}>{formatRange(job.startDate, job.endDate)}</time>
          </div>
          <div className="org">{job.company ?? job.institution}{job.facility && ` · ${job.facility}`}</div>
          <Points items={job.description ?? job.highlights} />
          {job.projects?.map((project, projectIndex) => <details key={project.name} open={jobIndex === 0 && projectIndex === 0}>
            <summary>{project.name}</summary>
            <Points items={project.description ?? project.highlights} />
          </details>)}
        </article>)}
      </section>
      {!!resume.projects?.length && <section>
        <h2 className="label">Projects</h2>
        {resume.projects.map((project) => <article key={project.name}>
          <div className="job">
            <h3>{project.link
              ? <a href={project.link} target="_blank" rel="noreferrer">{project.name}<ArrowUpRight size={18} /></a>
              : project.name}</h3>
            {project.startDate && <time>{formatRange(project.startDate, project.endDate)}</time>}
          </div>
          <Points items={project.description ?? project.highlights} />
        </article>)}
      </section>}
    </div>
    <aside>
      <section>
        <h2 className="label">Education</h2>
        {resume.education.map((school) => <article key={`${school.institution}-${school.startDate}`}>
          <h3>{school.institution}</h3>
          <div className="org">{school.studyType} · <time>{school.endDate.slice(0, 4)}</time></div>
          <p>{school.area}</p>
        </article>)}
      </section>
      <section>
        <h2 className="label">Skills</h2>
        {resume.skills.map((group, index) => <div className="skills" key={group.category ?? group.name ?? index}>
          <strong>{group.category ?? group.name}</strong>
          <p>{group.keywords.join(', ')}</p>
        </div>)}
      </section>
    </aside>
  </div>;
}
