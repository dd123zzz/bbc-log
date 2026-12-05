import { useEffect, useRef, useState, type ReactNode } from 'react';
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
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    const el = titleRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry) setCollapsed(!entry.isIntersecting && (entry.boundingClientRect?.top ?? -1) < 0);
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
            disabled={!collapsed}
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
          collapsed={collapsed}
          aria-label={action.label}
          icon={action.icon}
          onClick={action.onClick}
        />
      )}
    </>
  );
}
