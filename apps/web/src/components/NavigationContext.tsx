import { useEffect, useMemo } from 'react';
import { useLocation, useNavigationType, Link as RouterLink } from 'react-router-dom';
import { Button } from '@mui/material';
import { queryScope } from '../api/queryScope';

const scrollPositions = new Map<string, { x: number; y: number }>();

export function NavigationContext() {
  const location = useLocation();
  const navigationType = useNavigationType();
  const scope = queryScope.key;
  const params = new URLSearchParams(location.search);
  const target = useMemo(() => { const values = new URLSearchParams(location.search); return ['rackdevice', 'floor', 'building', 'site', 'reservation', 'subnet'].map(kind => ({ kind, id: Number(values.get(kind)) })).find(value => Number.isSafeInteger(value.id) && value.id > 0); }, [location.search]);
  useEffect(() => {
    const key = scope + ':' + location.pathname + location.search;
    const saved = scrollPositions.get(key);
    let restoring = !target && !!saved && (navigationType === 'POP' || location.state?.restoreScroll === true);
    const remember = () => {
      if (restoring) return;
      scrollPositions.set(key, { x: window.scrollX, y: window.scrollY });
      if (scrollPositions.size > 100) scrollPositions.delete(scrollPositions.keys().next().value!);
    };
    const restore = () => {
      if (!restoring || !saved) return;
      const max = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
      if (max < saved.y) return;
      window.scrollTo(saved.x, saved.y); restoring = false;
    };
    const cancel = () => { restoring = false; remember(); };
    const observer = new ResizeObserver(restore);
    if (restoring) observer.observe(document.getElementById('main') ?? document.body);
    const timeout = window.setTimeout(() => {
      if (restoring && saved) { window.scrollTo(saved.x, saved.y); restoring = false; }
    }, 3000);
    window.addEventListener('scroll', remember, { passive: true });
    window.addEventListener('wheel', cancel, { passive: true });
    window.addEventListener('touchstart', cancel, { passive: true });
    restore();
    return () => {
      window.clearTimeout(timeout); observer.disconnect();
      window.removeEventListener('scroll', remember); window.removeEventListener('wheel', cancel); window.removeEventListener('touchstart', cancel);
    };
  }, [location.key, location.pathname, location.search, location.state, navigationType, scope, target]);
  useEffect(() => {
    if (!target) return;
    let cleanup: (() => void) | undefined;
    const focus = () => {
      const element = document.getElementById(target.kind + '-' + target.id);
      if (!element) return;
      element.scrollIntoView({ block: 'center', behavior: 'smooth' });
      element.classList.add('nv-search-target');
      element.setAttribute('tabindex', '-1'); element.focus({ preventScroll: true });
      const timer = window.setTimeout(() => element.classList.remove('nv-search-target'), 5000);
      cleanup = () => { window.clearTimeout(timer); element.classList.remove('nv-search-target'); };
      observer.disconnect();
    };
    const observer = new MutationObserver(focus);
    observer.observe(document.body, { childList: true, subtree: true }); focus();
    return () => { observer.disconnect(); cleanup?.(); };
  }, [location.key, target]);
  const back = params.get('returnTo');
  return back?.startsWith('/') && !back.startsWith('//') && !back.includes('\\') ? <Button component={RouterLink} to={back} state={{ restoreScroll: true }} sx={{ mb: 1, displayPrint: 'none' }}>Zurück zum Arbeitsablauf</Button> : null;
}
