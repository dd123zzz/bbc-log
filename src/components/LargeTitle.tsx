import { useEffect, useRef, useState, type ReactNode } from 'react';
import './LargeTitle.css';

export function LargeTitle({ title, children }: { title: string; children?: ReactNode }) {
  const titleRef = useRef<HTMLHeadingElement>(null);
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    const el = titleRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      ([entry]) => {
        // Collapsed once the title has scrolled off the top.
        setCollapsed(!entry.isIntersecting && entry.boundingClientRect.top < 0);
      },
      { threshold: 0 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <header className="large-title">
      <div className="large-title__bar" data-visible={collapsed} aria-hidden="true">
        <span className="large-title__compact">{title}</span>
      </div>
      <div className="large-title__row">
        <h1 ref={titleRef} className="large-title__h1">
          {title}
        </h1>
        {children}
      </div>
    </header>
  );
}
