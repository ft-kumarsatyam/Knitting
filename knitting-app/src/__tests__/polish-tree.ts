// Test helper: expands components that use no hooks into their HTML elements, so a test can read
// styles and refs and press buttons without a browser.
export type Node = { tag: string; props: Record<string, any>; children: (Node | string)[] };

export const expand = (element: unknown): (Node | string)[] => {
  if (element === null || element === undefined || typeof element === 'boolean') return [];
  if (typeof element === 'string' || typeof element === 'number') return [String(element)];
  if (Array.isArray(element)) return element.flatMap(expand);

  const { type, props } = element as { type: unknown; props: Record<string, any> };

  if (typeof type === 'function') return expand(type(props));
  if (typeof type !== 'string') return expand(props.children);

  return [{ tag: type, props, children: expand(props.children) }];
};

export const findAll = (nodes: (Node | string)[], match: (node: Node) => boolean): Node[] =>
  nodes.flatMap((node) => (typeof node === 'string' ? [] : [...(match(node) ? [node] : []), ...findAll(node.children, match)]));

export const textOf = (node: Node | string): string => (typeof node === 'string' ? node : node.children.map(textOf).join(''));
