// Every provider Knitting knows. A new service is one adapter added to this list.
import { AI_ADAPTERS } from './ai.ts';
import { EMAIL_ADAPTERS } from './email.ts';
import type { Adapter } from './types.ts';

export const ADAPTERS: Adapter[] = [...AI_ADAPTERS, ...EMAIL_ADAPTERS];

export const adapterFor = (key: string): Adapter | undefined => ADAPTERS.find((adapter) => adapter.key === key);
