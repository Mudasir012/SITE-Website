import { useState } from 'react';
import { ArrowUpRight, Download, Menu, X } from 'lucide-react';
import { event } from '../data/event.js';
import { prefetchPage } from '../App.jsx';

export const PAGES = [
  { id: 'home', label: 'Home', path: '/' },
  { id: 'about', label: 'About', path: '/about' },
  { id: 'tracks', label: 'Events', path: '/tracks' },
  { id: 'schedule', label: 'Schedule', path: '/schedule' },
  { id: 'faq', label: 'FAQ', path: '/faq' },
];

const focusRing =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-arcade-lime focus-visible:ring-offset-2 focus-visible:ring-offset-black';

export default function Navbar({ activePage, onNavigate }) {
  const [menuOpen, setMenuOpen] = useState(false);

  const navigate = (pageId, path) => {
    setMenuOpen(false);
    onNavigate(pageId, path);
  };

  return (
    <header className="sticky top-0 z-50 bg-black font-display">
      <nav aria-label="Primary" className="wrap flex h-16 items-center justify-between gap-2 sm:h-[72px] sm:gap-6 lg:gap-8">
        {/* Brand */}
        <button
          type="button"
          onClick={() => navigate('home', '/')}
          className={`group flex min-w-0 shrink-0 items-center gap-2 transition-transform duration-200 hover:scale-[1.02] sm:gap-4 ${focusRing}`}
          aria-label="CITE 2026 — home"
        >
          <img
            src={`${import.meta.env.BASE_URL}CITE_New_Logo_White.png`}
            alt="CITE 2026"
            className="h-7 w-auto shrink-0 object-contain sm:h-10"
          />
          <span aria-hidden="true" className="h-5 w-px rounded-full bg-white/75 sm:h-8" />
          <img
            src={`${import.meta.env.BASE_URL}CUI%20Logo.png`}
            alt="COMSATS University Islamabad"
            className="h-7 w-7 shrink-0 rounded-full object-contain sm:h-10 sm:w-10"
          />
        </button>

        {/* Desktop links */}
        <ul className="mx-auto hidden items-center gap-2 lg:flex xl:gap-3">
          {PAGES.map((page) => {
            const isActive = activePage === page.id;
            return (
              <li key={page.id}>
                <button
                  type="button"
                  onClick={() => navigate(page.id, page.path)}
                  onMouseEnter={() => prefetchPage(page.id)}
                  onFocus={() => prefetchPage(page.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`border-b-2 px-3 py-1.5 text-[13px] font-semibold transition-colors duration-200 ${focusRing} ${
                    isActive
                      ? 'border-white text-white'
                      : 'border-transparent text-white/70 hover:text-white'
                  }`}
                >
                  {page.label}
                </button>
              </li>
            );
          })}
          <li>
            <a
              href={`${import.meta.env.BASE_URL}CITE-2026-Rulebook-v5.pdf`}
              download="CITE 2026 Rulebook.pdf"
              className={`inline-flex items-center gap-1 border-b-2 border-transparent px-3 py-1.5 text-[13px] font-semibold text-white/70 transition-colors duration-200 hover:text-white ${focusRing}`}
            >
              Rulebook
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          </li>
        </ul>

        {/* Actions */}
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-5">
          <a
            href={event.registrationUrl}
            target="_blank"
            rel="noopener noreferrer"
            className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md bg-arcade-lime px-2.5 py-1.5 text-[10px] font-bold uppercase tracking-wider text-arcade-ink transition-colors hover:bg-white sm:gap-1.5 sm:px-3.5 sm:py-2 sm:text-[11px] ${focusRing}`}
          >
            <span className="hidden sm:inline">Register as an Ambassador</span>
            <span className="sm:hidden">Ambassador</span>
            <ArrowUpRight className="h-3.5 w-3.5 sm:h-4 sm:w-4" aria-hidden="true" />
          </a>
          <button
            type="button"
            onClick={() => setMenuOpen((open) => !open)}
            aria-expanded={menuOpen}
            aria-controls="mobile-navigation"
            aria-label={menuOpen ? 'Close menu' : 'Open menu'}
            className={`grid h-9 w-9 shrink-0 place-items-center rounded-md text-white transition-colors hover:bg-white/10 lg:hidden ${focusRing}`}
          >
            {menuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </nav>

      {/* Mobile menu */}
      {menuOpen && (
        <div id="mobile-navigation" className="max-h-[calc(100dvh-4rem)] overflow-y-auto border-t border-white/15 bg-arcade-coal lg:hidden">
          <ul className="wrap flex flex-col py-2">
            {PAGES.map((page) => {
              const isActive = activePage === page.id;
              return (
                <li key={page.id}>
                  <button
                    type="button"
                    onClick={() => navigate(page.id, page.path)}
                    aria-current={isActive ? 'page' : undefined}
                    className={`flex w-full items-center justify-between border-b border-white/10 px-2 py-3 text-left text-sm font-semibold transition-colors ${
                      isActive ? 'text-white' : 'text-white/70 hover:text-white'
                    } ${focusRing}`}
                  >
                    {page.label}
                    {isActive && <span aria-hidden="true" className="h-0.5 w-6 bg-white" />}
                  </button>
                </li>
              );
            })}
            <li>
              <a
                href={`${import.meta.env.BASE_URL}CITE-2026-Rulebook-v5.pdf`}
                download="CITE 2026 Rulebook.pdf"
                onClick={() => setMenuOpen(false)}
                className={`flex w-full items-center justify-between px-2 py-3 text-left text-sm font-semibold text-white/70 transition-colors hover:text-white ${focusRing}`}
              >
                Rulebook
                <Download className="h-4 w-4" aria-hidden="true" />
              </a>
            </li>
          </ul>
        </div>
      )}
    </header>
  );
}
