// Tests render screens to HTML; this avoids adding @types/react-dom for one function.
declare module 'react-dom/server' {
  export const renderToStaticMarkup: (element: import('react').ReactElement) => string;
}
