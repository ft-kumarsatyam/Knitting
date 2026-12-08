// Takes API keys out of text that is about to be stored or shown. Call it before cutting the
// text short: half a key no longer matches.
const KEY_SHAPE = /sk-ant-[A-Za-z0-9_-]+/g;

export const redactKeys = (text: string, key?: string): string =>
  (key ? text.split(key).join('[key]') : text).replace(KEY_SHAPE, '[key]');
