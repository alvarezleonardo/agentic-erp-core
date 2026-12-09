import { clsx, type ClassValue } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

// `text-micro` es un tamano de la escala propia (globals.css): se le avisa al merge para que no lo confunda con un color.
const twMerge = extendTailwindMerge({ extend: { classGroups: { 'font-size': [{ text: ['micro'] }] } } });

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
