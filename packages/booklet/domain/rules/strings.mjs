// Identifier fields are not customer-visible text (role, kind, icon names and evidence IDs).
export const ID_KEYS = /\.(role|kind|icon|target|actor_kind|slot|asset|scene|tone)$|\.evidence_ids\[\d+\]$/;

// Yields [path, string] for every string in a nested value, with paths such as 'pages[1].captions[0].text'.
export function* walk(node, path) {
  if (typeof node === 'string') yield [path, node];
  else if (Array.isArray(node)) for (const [i, value] of node.entries()) yield* walk(value, `${path}[${i}]`);
  else if (node && typeof node === 'object') for (const [key, value] of Object.entries(node)) yield* walk(value, `${path}.${key}`);
}
