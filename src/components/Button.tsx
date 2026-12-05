import type { ButtonHTMLAttributes } from 'react';
import { PlusIcon } from './icons.tsx';
import './Button.css';

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary';
};

export function Button({
  variant = 'primary',
  className = '',
  type = 'button',
  ...rest
}: ButtonProps) {
  return <button type={type} className={`btn btn--${variant} ${className}`.trim()} {...rest} />;
}

export function Fab({
  'aria-label': ariaLabel,
  className = '',
  type = 'button',
  ...rest
}: Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label' | 'children'> & {
  'aria-label': string;
}) {
  return (
    <button type={type} aria-label={ariaLabel} className={`fab ${className}`.trim()} {...rest}>
      <PlusIcon />
    </button>
  );
}
