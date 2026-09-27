import { BookletError } from './errors.mjs';
import { attachParticle, PARTICLE_PAIRS } from './korean.mjs';

// Card templates are data written by people and by Hermes drafts, so the syntax stays small:
//   '{path}' and '{path|filter|...}' inside strings, '{=path}' for a raw value,
//   {$if: $path, $then, $else} for conditions and {$slot: key, label, value} for personalization entries.
// A failed $if without $else yields OMIT, and the parent object or list drops it.
export const OMIT = Symbol('omit');

const RAW = /^\{=([^{}|]+)\}$/;
const PLACEHOLDER = /\{([^{}]*)\}/g;

export const present = value => value !== null && value !== undefined && value !== false && value !== '';

export function lookup(scope, path) {
  let node = scope;
  for (const key of path.split('.')) {
    if (node === null || typeof node !== 'object' || !Object.hasOwn(node, key)) {
      throw new BookletError('TEMPLATE_UNKNOWN_VALUE', `Unknown template value: ${path}`, { path });
    }
    node = node[key];
  }
  return node;
}

export function reference(ref, where) {
  if (typeof ref !== 'string' || !/^\$[A-Za-z_][\w.]*$/.test(ref)) {
    throw new BookletError('TEMPLATE_SYNTAX', `${where} needs a $name reference, got ${JSON.stringify(ref)}`, { ref });
  }
  return ref.slice(1);
}

function applyFilter(text, filter, scope) {
  if (filter === 'count') return `${text}${lookup(scope, 'pack.count_unit')}`;
  if (PARTICLE_PAIRS.includes(filter)) return attachParticle(text, filter);
  throw new BookletError('TEMPLATE_FILTER_UNKNOWN', `Unknown template filter: ${filter}`, { filter });
}

function renderString(text, scope) {
  const raw = RAW.exec(text);
  if (raw) return structuredClone(lookup(scope, raw[1].trim()));
  if (/[{}]/.test(text.replace(PLACEHOLDER, ''))) throw new BookletError('TEMPLATE_SYNTAX', `Unbalanced braces in ${JSON.stringify(text)}`, { text });
  return text.replace(PLACEHOLDER, (_, body) => {
    const [path, ...filters] = body.split('|').map(part => part.trim());
    if (!path || path.startsWith('=')) throw new BookletError('TEMPLATE_SYNTAX', `Malformed placeholder {${body}} in ${JSON.stringify(text)}`, { text });
    const value = lookup(scope, path);
    if (value === null || value === undefined) throw new BookletError('TEMPLATE_EMPTY_VALUE', `Template value is empty: ${path}`, { path });
    if (typeof value === 'object') throw new BookletError('TEMPLATE_SYNTAX', `Use {=${path}} to insert a list or an object`, { path });
    return filters.reduce((acc, filter) => applyFilter(acc, filter, scope), String(value));
  });
}

function renderCondition(node, scope) {
  const keys = Object.keys(node);
  if (!Object.hasOwn(node, '$then') || keys.some(key => !['$if', '$then', '$else'].includes(key))) {
    throw new BookletError('TEMPLATE_SYNTAX', `$if needs $then and allows only $else, got ${keys.join(', ')}`, { keys });
  }
  if (present(lookup(scope, reference(node.$if, '$if')))) return renderTemplate(node.$then, scope);
  return Object.hasOwn(node, '$else') ? renderTemplate(node.$else, scope) : OMIT;
}

function renderSlot(node, scope) {
  const keys = Object.keys(node);
  if (typeof node.$slot !== 'string' || typeof node.label !== 'string' || keys.some(key => !['$slot', 'label', 'value'].includes(key))) {
    throw new BookletError('TEMPLATE_SYNTAX', `$slot needs a slot key and a label, and allows only value, got ${keys.join(', ')}`, { keys });
  }
  const slot = Object.hasOwn(scope, 'slots') ? scope.slots[node.$slot] : undefined;
  if (!slot || !present(slot.value)) return OMIT;
  return {
    slot: renderString(node.label, scope),
    value: node.value === undefined ? slot.value : renderTemplate(node.value, scope),
    evidence_ids: [...slot.fact_ids],
  };
}

export function renderTemplate(node, scope) {
  if (typeof node === 'string') return renderString(node, scope);
  if (Array.isArray(node)) return node.map(item => renderTemplate(item, scope)).filter(item => item !== OMIT);
  if (node === null || typeof node !== 'object') return node;
  if (Object.hasOwn(node, '$if')) return renderCondition(node, scope);
  if (Object.hasOwn(node, '$slot')) return renderSlot(node, scope);
  const out = {};
  for (const [key, value] of Object.entries(node)) {
    if (key.startsWith('$')) throw new BookletError('TEMPLATE_SYNTAX', `Unknown template key: ${key}`, { key });
    const rendered = renderTemplate(value, scope);
    if (rendered !== OMIT) out[key] = rendered;
  }
  return out;
}
