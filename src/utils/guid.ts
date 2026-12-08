import { randomUUID } from 'node:crypto';

export function generateGuid(): string {
  return randomUUID();
}
