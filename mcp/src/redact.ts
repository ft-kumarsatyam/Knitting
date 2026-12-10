// Takes keys and tokens out of any text before it is shown, logged or stored (the idea of the
// app's redactKeys). Run it before cutting text short: half a key no longer matches.
const SHAPES = [
  // CRM API keys are JSON Web Tokens.
  /eyJ[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{4,}/g,
  // Anthropic keys.
  /sk-ant-[A-Za-z0-9_-]+/g,
  // Anything sent as a bearer token.
  /(Bearer\s+)[^\s"']+/gi,
];

// Characters that show nothing, or that the text cleaner (text.ts) takes out, and the two joiners it
// keeps. A key written with one of them inside is still the key: once the text is cleaned the pieces
// join up again. They are left out of the copy that is searched.
const HIDDEN = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F­؜​-‏‪-‮⁠-⁤⁦-⁩︀-️﻿]|\uDB40[\uDC00-\uDDEF]/;
const HIDDEN_ALL = new RegExp(HIDDEN.source, 'g');

const redactPlain = (text: string, secrets: readonly (string | undefined)[]): string => {
  let out = text;

  for (const secret of secrets) {
    // A very short value would blank out ordinary words; real keys are long.
    if (secret && secret.length >= 8) out = out.split(secret).join('[key]');
  }

  return out
    .replace(SHAPES[0], '[key]')
    .replace(SHAPES[1], '[key]')
    .replace(SHAPES[2], '$1[key]');
};

export const redactSecrets = (text: string, secrets: readonly (string | undefined)[] = []): string => {
  const original = String(text);

  if (!HIDDEN.test(original)) return redactPlain(original, secrets);

  // Search a copy without the hidden characters. Text with no key is returned as it was, hidden
  // characters and all; text with one comes back without them, so the key cannot survive in pieces.
  const stripped = original.replace(HIDDEN_ALL, '');
  const redacted = redactPlain(stripped, secrets);

  return redacted === stripped ? original : redacted;
};
