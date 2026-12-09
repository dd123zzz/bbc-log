import type { HTMLAttributes, ReactNode } from 'react';
import { Link } from 'react-router-dom';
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
  to,
  linkState,
  onClick,
  actions,
}: {
  title: ReactNode;
  detail?: ReactNode;
  trailing?: ReactNode;
  /** Makes the row a link. */
  to?: string;
  /** Router location state passed along with `to` (e.g. where the link was opened from). */
  linkState?: unknown;
  /** Makes the row a button. */
  onClick?: () => void;
  /** Extra controls beside the row's main action (kept outside it so they are not nested). */
  actions?: ReactNode;
}) {
  const body = (
    <>
      <div className="list-row__main">
        <span className="list-row__title">{title}</span>
        {detail != null && <span className="list-row__detail">{detail}</span>}
      </div>
      {trailing != null && <span className="list-row__trailing tabular">{trailing}</span>}
      {(to !== undefined || onClick) && (
        <span className="list-row__chevron" aria-hidden="true">
          ›
        </span>
      )}
    </>
  );
  return (
    <li className="list-row">
      {to !== undefined ? (
        <Link to={to} state={linkState} className="list-row__action">
          {body}
        </Link>
      ) : onClick ? (
        <button type="button" className="list-row__action" onClick={onClick}>
          {body}
        </button>
      ) : (
        <div className="list-row__action">{body}</div>
      )}
      {actions}
    </li>
  );
}
