// Text cleaning, copied from app/src/discovery/text.ts (this package imports nothing from the app).
// Everything read from the CRM may have come from a web page: it is cleaned, shortened and passed
// on as data.

// Control characters, and characters that hide or reorder text. ZWNJ and ZWJ stay: Indian scripts need them.
const UNWANTED = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F؜​‎‏‪-‮⁠-⁤⁦-⁩﻿]|\uDB40[\uDC00-\uDC7F]/g;

export const truncate = (value: string, length: number) => {
  const characters = Array.from(value);

  return characters.length <= length ? value : `${characters.slice(0, length - 1).join('').trimEnd()}…`;
};

// One line, no hidden characters, bounded length.
export const cleanLine = (value: unknown, length = 200): string => {
  if (typeof value !== 'string') return '';

  return truncate(value.replace(/\r\n?|\n|\t/g, ' ').replace(UNWANTED, '').replace(/\s+/g, ' ').trim(), length);
};

export const cleanBlock = (value: unknown, length = 5000): string => {
  if (typeof value !== 'string') return '';

  const text = value
    .replace(/\r\n?/g, '\n')
    .replace(UNWANTED, '')
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return truncate(text, length);
};
