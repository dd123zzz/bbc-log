import type { HTMLAttributes, ReactNode } from 'react';
import './Card.css';

export function Card({ className = '', ...rest }: HTMLAttributes<HTMLDivElement>) {
  return <div className={`card ${className}`.trim()} {...rest} />;
}

export function ListGroup({ className = '', ...rest }: HTMLAttributes<HTMLUListElement>) {
  return <ul className={`list-group ${className}`.trim()} {...rest} />;
}

export function ListRow({
  title,
  detail,
  trailing,
}: {
  title: ReactNode;
  detail?: ReactNode;
  trailing?: ReactNode;
}) {
  return (
    <li className="list-row">
      <div className="list-row__main">
        <span className="list-row__title">{title}</span>
        {detail != null && <span className="list-row__detail">{detail}</span>}
      </div>
      {trailing != null && <span className="list-row__trailing tabular">{trailing}</span>}
    </li>
  );
}
