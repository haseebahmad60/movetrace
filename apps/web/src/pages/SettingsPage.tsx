import { useCallback, useEffect, useRef, useState, type MouseEvent } from 'react';
import { AboutSection } from '../components/settings/AboutSection';
import { AccountSection } from '../components/settings/AccountSection';
import { AppearanceSection } from '../components/settings/AppearanceSection';
import { DataSection } from '../components/settings/DataSection';
import { GamesSection } from '../components/settings/GamesSection';
import { focusSection } from '../components/settings/parts';
import { TrainingSection } from '../components/settings/TrainingSection';
import { hrefFor } from '../nav';
import '../components/settings/settings.css';

const SECTIONS = [
  { id: 'account', title: 'Account' },
  { id: 'training', title: 'Training' },
  { id: 'appearance', title: 'Appearance' },
  { id: 'games', title: 'Games and analysis' },
  { id: 'data', title: 'Your data' },
  { id: 'about', title: 'About' },
];

const topOf = (id: string) =>
  document.getElementById(`settings-${id}`)?.getBoundingClientRect().top ?? Infinity;

/**
 * Which section is at the top of the window, and a way to go to one. All sections are on one
 * page, so the browser's own search finds every setting (D-340).
 */
function useSections() {
  const [current, setCurrent] = useState(SECTIONS[0]!.id);
  /** Where the last jump left its section. Near the end of the page that is not the top. */
  const jump = useRef<{ id: string; top: number } | null>(null);

  const goTo = useCallback((id: string) => {
    document.getElementById(`settings-${id}`)?.scrollIntoView();
    focusSection(id);
    jump.current = { id, top: topOf(id) };
    setCurrent(id);
  }, []);

  useEffect(() => {
    const onScroll = () => {
      // The section the player chose stays marked until they scroll away from it.
      if (jump.current && Math.abs(topOf(jump.current.id) - jump.current.top) < 8) return;
      jump.current = null;
      const atEnd =
        window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2;
      const passed = SECTIONS.filter((s) => atEnd || topOf(s.id) < window.innerHeight / 3);
      setCurrent((passed.at(-1) ?? SECTIONS[0]!).id);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  return { current, goTo };
}

/**
 * Everything the player can change, in six sections. Each is a file of its own in
 * components/settings, and reads and saves its settings itself (learn note 75).
 * "#/settings?section=data" opens the page at one of them.
 */
export function SettingsPage({ params }: { params: URLSearchParams }) {
  const { current, goTo } = useSections();
  const wanted = params.get('section');
  useEffect(() => {
    if (SECTIONS.some((s) => s.id === wanted)) goTo(wanted!);
  }, [wanted, goTo]);

  function onLink(e: MouseEvent, id: string) {
    // A new tab or window is the browser's work.
    if (e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    // Replaced, not added: Back should leave Settings, not walk through its sections.
    history.replaceState(history.state, '', hrefFor('settings', { section: id }));
    goTo(id);
  }

  return (
    <div className="settings">
      <div className="settings-head">
        <h1>Settings</h1>
        <p className="muted">
          Every change is saved right away, in this browser. Your daily goal goes with your account.
        </p>
      </div>
      <nav className="settings-nav" aria-label="Sections">
        {SECTIONS.map(({ id, title }) => (
          <a
            key={id}
            href={hrefFor('settings', { section: id })}
            aria-current={id === current ? 'true' : undefined}
            onClick={(e) => onLink(e, id)}
          >
            {title}
          </a>
        ))}
      </nav>
      <div className="settings-body">
        <AccountSection params={params} />
        <TrainingSection />
        <AppearanceSection />
        <GamesSection />
        <DataSection />
        <AboutSection />
      </div>
    </div>
  );
}
