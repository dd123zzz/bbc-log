import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Fab } from './Fab.tsx';
import './LargeTitle.css';

interface TitleAction {
  label: string;
  icon: ReactNode;
  onClick: () => void;
}

export function LargeTitle({
  title,
  children,
  action,
}: {
  title: string;
  children?: ReactNode;
  action?: TitleAction;
}) {
  const titleRef = useRef<HTMLHeadingElement>(null);
  const fabRef = useRef<HTMLButtonElement>(null);
  const compactRef = useRef<HTMLButtonElement>(null);
  const focusTarget = useRef<boolean | null>(null);
  const [collapsed, setCollapsed] = useState(false);

  useLayoutEffect(() => {
    if (focusTarget.current === collapsed) {
      (collapsed ? compactRef : fabRef).current?.focus({ preventScroll: true });
      focusTarget.current = null;
    }
  }, [collapsed]);

  useEffect(() => {
    const el = titleRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      ([entry]) => {
        if (!entry) return;
        const next = !entry.isIntersecting && (entry.boundingClientRect?.top ?? -1) < 0;
        const hiding = (next ? fabRef : compactRef).current;
        if (hiding && document.activeElement === hiding) focusTarget.current = next;
        setCollapsed(next);
      },
      { threshold: 0 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <>
      <div
        className="large-title__bar"
        data-visible={collapsed}
        data-action={!!action}
        aria-hidden={!collapsed}
      >
        <span className="large-title__compact" aria-hidden="true">
          {title}
        </span>
        {action && (
          <button
            type="button"
            className="large-title__action"
            aria-label={action.label}
            ref={compactRef}
            inert={!collapsed}
            aria-hidden={!collapsed || undefined}
            onClick={action.onClick}
          >
            {action.icon}
          </button>
        )}
      </div>
      <header className="large-title">
        <div className="large-title__row">
          <h1 ref={titleRef} className="large-title__h1">
            {title}
          </h1>
          {children}
        </div>
      </header>
      {action && (
        <Fab
          ref={fabRef}
          collapsed={collapsed}
          aria-label={action.label}
          icon={action.icon}
          onClick={action.onClick}
        />
      )}
    </>
  );
}
