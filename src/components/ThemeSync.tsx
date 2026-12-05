import { useEffect } from 'react';
import { usePeople } from '../hooks/usePeople.ts';

export function ThemeSync() {
  const {
    settings: { theme },
    loading,
  } = usePeople();

  useEffect(() => {
    if (loading) return;
    const root = document.documentElement;
    const previousTheme = root.getAttribute('data-theme');
    const colors = [...document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')];
    const previousColors = colors.map((meta) => meta.content);
    if (theme === 'light' || theme === 'dark') root.dataset.theme = theme;
    else delete root.dataset.theme;

    function syncColors() {
      const background = getComputedStyle(root).getPropertyValue('--bg').trim();
      if (background)
        colors.forEach((meta) => {
          meta.content = background;
        });
    }

    syncColors();
    const media = theme === 'system' ? window.matchMedia?.('(prefers-color-scheme: dark)') : null;
    media?.addEventListener('change', syncColors);
    return () => {
      media?.removeEventListener('change', syncColors);
      if (previousTheme === null) delete root.dataset.theme;
      else root.setAttribute('data-theme', previousTheme);
      colors.forEach((meta, index) => {
        meta.content = previousColors[index];
      });
    };
  }, [loading, theme]);

  return null;
}
