import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { PlusIcon } from './icons.tsx';
import './Button.css';
import './Fab.css';

type FabProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label' | 'children'> & {
  'aria-label': string;
  collapsed?: boolean;
  icon?: ReactNode;
};

export function Fab({
  'aria-label': label,
  collapsed = false,
  icon = <PlusIcon />,
  className = '',
  type = 'button',
  disabled,
  ...button
}: FabProps) {
  return (
    <button
      {...button}
      type={type}
      className={('fab ' + className).trim()}
      data-collapsed={collapsed}
      aria-label={label}
      aria-hidden={collapsed || undefined}
      disabled={collapsed || disabled}
    >
      {icon}
    </button>
  );
}
