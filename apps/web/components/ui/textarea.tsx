import type { TextareaHTMLAttributes } from 'react';
import { cn } from '@/lib/utils';
import { claseCampo } from './input';

export function Textarea({ className, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={cn(claseCampo, 'min-h-20 resize-y', className)} {...props} />;
}
