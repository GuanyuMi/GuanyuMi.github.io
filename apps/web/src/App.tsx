import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, ArrowUpRight, Pause, Play } from 'lucide-react';
import { Orb } from './components/orb/Orb';
import { ResumeContent } from './components/Resume';
import { publishedResume } from './lib/resumes';

const RESUME_HASHES = ['#/resume', '#/profile', '#resume'];
const isResumePage = () => RESUME_HASHES.includes(window.location.hash);
const prefersReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// Printed beside the city on the cover; only cities listed here get coordinates.
const COORDINATES: Record<string, string> = { Cupertino: '37.32° N  122.03° W' };

// origin: where the cover orb was; header: where the cover byline and contact links were.
type View = { profile: boolean; origin?: DOMRect; header?: DOMRect[] };

export default function App() {
  const resume = publishedResume;
  const { name, location } = resume.basics;
  const profileUrl = (network: string) => resume.basics.profiles.find((profile) => profile.network === network)?.url;
  const contacts = [
    { label: 'GitHub', href: profileUrl('GitHub') },
    { label: 'LinkedIn', href: profileUrl('LinkedIn') },
    { label: 'Email', href: resume.basics.email && `mailto:${resume.basics.email}` },
  ].filter((contact): contact is { label: string; href: string } => !!contact.href);
  const role = 'AI Engineer';
  const place = [location.city, location.region].filter(Boolean).join(', ');
  const [view, setView] = useState<View>(() => ({ profile: isResumePage() }));
  const [playing, setPlaying] = useState(() => !prefersReducedMotion());
  const headerRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const handleHashChange = () => {
      const profile = isResumePage();
      // Measure the cover orb before it moves, so it can glide into its résumé slot.
      const animate = profile && !prefersReducedMotion();
      const origin = animate ? document.querySelector('.plate canvas')?.getBoundingClientRect() : undefined;
      const header = animate && headerRef.current
        ? [...headerRef.current.children].map((child) => child.getBoundingClientRect())
        : undefined;
      setView({ profile, origin, header });
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  const { profile, origin } = view;

  // The résumé header sits on the narrower sheet: glide each item from its cover position.
  useLayoutEffect(() => {
    const items = headerRef.current?.children;
    if (!view.header || !items) return;
    const animations = [...items].map((item, index) => {
      const from = view.header![index];
      const to = item.getBoundingClientRect();
      if (!from) return undefined;
      return item.animate(
        [{ transform: `translate(${from.left - to.left}px, ${from.top - to.top}px)` }, { transform: 'none' }],
        { duration: 1250, easing: 'cubic-bezier(.45,0,.2,1)' },
      );
    });
    return () => animations.forEach((animation) => animation?.cancel());
  }, [view]);
  return <main className={`grain ${profile ? 'grain-resume' : 'poster'}${origin ? ' entering' : ''}`}>
    <header ref={headerRef}>
      {/* The name heads the cover; on the résumé the page title is "Résumé". */}
      <a className="byline" href="#/">{profile ? <strong className="name">{name}</strong> : <h1 className="name">{name}</h1>}<span>{role}</span></a>
      <nav className="contacts" aria-label="Contact">
        {contacts.map(({ label, href }) => href.startsWith('mailto:')
          ? <a key={label} href={href}>{label}</a>
          : <a key={label} href={href} target="_blank" rel="noreferrer">{label}<ArrowUpRight size={16} /></a>)}
      </nav>
    </header>
    <section className={profile ? 'grain-title' : 'plate'}>
      {profile ? <h1>Résumé</h1> : <span>Agent systems</span>}
      <Orb playing={playing} interactive={!profile} origin={origin} />
      {!profile && <span>Machine learning</span>}
      {/* Print registration targets where the horizon meets the side labels. */}
      {!profile && <><i className="reg reg-start" aria-hidden="true" /><i className="reg reg-end" aria-hidden="true" /></>}
    </section>
    {profile && <ResumeContent resume={resume} />}
    <footer>
      {profile
        ? <a href="#/"><ArrowLeft size={17} /> Home</a>
        : <button type="button" onClick={() => setPlaying(!playing)}>
          <i className={`signal${playing ? ' live' : ''}`} aria-hidden="true" />
          {playing ? <Pause size={16} fill="currentColor" /> : <Play size={16} fill="currentColor" />}
          {playing ? 'Pause' : 'Play'}
        </button>}
      {!profile && <a href="#/resume" className="grain-link">View résumé <ArrowRight size={21} /></a>}
      {profile ? <span className="colophon">© {new Date().getFullYear()} {name}</span> : <span className="label place">{place}{COORDINATES[location.city] && <span className="coords">{COORDINATES[location.city]}</span>}</span>}
    </footer>
  </main>;
}
