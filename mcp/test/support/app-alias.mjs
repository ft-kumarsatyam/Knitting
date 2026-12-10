// Lets a test import app files that use the app's `src/...` path alias (tsconfig paths).
// Used only by tests that compare this package with the app; the server itself imports no app file.
export async function resolve(specifier, context, next) {
  if (specifier.startsWith('src/')) {
    return next(new URL(`../../../app/${specifier}.ts`, import.meta.url).href, context);
  }

  return next(specifier, context);
}
