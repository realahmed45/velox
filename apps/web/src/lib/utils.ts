import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export const usd = (n: number) => `$${n.toLocaleString('en-US')}`;
export const num = (n: number) => n.toLocaleString('en-US');
