import { ProviderError } from './types.ts';

const kindOf = (status: number) => {
  if (status === 401) return 'auth' as const;
  if (status === 429 || status === 403) return 'rate_limit' as const;
  if (status >= 400 && status < 500) return 'bad_request' as const;

  return 'unclear' as const;
};

/**
 * One JSON request to a provider. Redirects are refused so a key is never carried elsewhere,
 * and the provider's own error text is not repeated (it can echo what was sent).
 */
export const requestJson = async (
  fetch: typeof globalThis.fetch,
  url: string,
  init: RequestInit = {},
  timeoutMs = 30_000,
): Promise<any> => {
  let response: Response;

  try {
    response = await fetch(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(timeoutMs) });
  } catch {
    throw new ProviderError('unclear', 'No answer from the provider.');
  }

  if (response.status !== 200) {
    throw new ProviderError(kindOf(response.status), `The provider answered with HTTP ${response.status}.`);
  }

  try {
    return await response.json();
  } catch {
    throw new ProviderError('unclear', 'The provider sent an answer that could not be read.');
  }
};
