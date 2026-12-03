import { useLayoutEffect, useRef } from 'react';
import { useLocation, useNavigationType, type NavigationType } from 'react-router-dom';

/**
 * Whether a navigation should start the new page at the top. Back and forward keep the browser's
 * own position, and filter changes on the same page (new query string only) keep the list in view.
 */
export function startsAtTop(navigation: `${NavigationType}`, from: string, to: string) {
  return navigation !== 'POP' && from !== to;
}

/** Waits for the element a "#section" link points at, since pages render their sections after data loads. */
function scrollToSection(id: string) {
  let tries = 0;
  let frame = 0;
  const look = () => {
    const section = document.getElementById(id);
    if (section) section.scrollIntoView();
    else if (++tries < 300) frame = window.requestAnimationFrame(look);
  };
  look();
  return () => window.cancelAnimationFrame(frame);
}

/**
 * A link clicked near the bottom of one page used to open the next page scrolled to the bottom too,
 * so footer links looked like they did nothing. New pages now open at the top, or at their "#section".
 */
export function useScrollOnNavigate(skip: boolean) {
  const location = useLocation();
  const navigation = useNavigationType();
  const previous = useRef(location.pathname);
  useLayoutEffect(() => {
    const from = previous.current;
    previous.current = location.pathname;
    if (skip || !startsAtTop(navigation, from, location.pathname)) return;
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    const id = decodeURIComponent(location.hash.slice(1));
    return id ? scrollToSection(id) : undefined;
  }, [location.key, location.pathname, location.hash, navigation, skip]);
}
