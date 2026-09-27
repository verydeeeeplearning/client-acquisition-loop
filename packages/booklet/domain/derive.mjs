import { BookletError } from './errors.mjs';
import { renderTemplate, lookup, present, OMIT } from './template.mjs';

const isNumber = value => typeof value === 'number' && Number.isFinite(value);
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);

function checked(name, values, count, valid) {
  if (values.length !== count || !valid(values)) throw new BookletError('TEMPLATE_FUNCTION_ARGS', `Invalid arguments for ${name}`, { fn: name });
  return values;
}

// The only calculations a card can request. Arguments that start with $ are scope references.
export const DERIVE_FUNCTIONS = Object.freeze({
  coalesce: (...values) => values.find(present) ?? null,
  and: (...values) => values.every(present),
  not: (...values) => !present(checked('not', values, 1, () => true)[0]),
  gte: (...values) => {
    const [value, limit] = checked('gte', values, 2, ([, bound]) => isNumber(bound));
    return isNumber(value) && value >= limit;
  },
  minus: (...values) => {
    const [a, b] = checked('minus', values, 2, pair => pair.every(isNumber));
    return a - b;
  },
  // Pending cells sit at the same relative positions in every grid size (prototype ratios 0.113, 0.371, 0.774).
  grid_positions: (...values) => {
    const [total, ratios] = checked('grid_positions', values, 2, ([count, list]) => Number.isInteger(count) && count > 0 && Array.isArray(list) && list.every(r => isNumber(r) && r >= 0 && r <= 1));
    return ratios.map(ratio => Math.max(1, Math.round(total * ratio)));
  },
  pick: (...values) => {
    const [list, keys] = checked('pick', values, 2, ([items, spec]) => Array.isArray(items) && items.every(isRecord) && (Array.isArray(spec) || isRecord(spec)));
    const mapping = Array.isArray(keys) ? Object.fromEntries(keys.map(key => [key, key])) : keys;
    return list.map(item => Object.fromEntries(Object.entries(mapping).map(([to, from]) => [to, item[from]])));
  },
  without: (...values) => {
    const [list, value] = checked('without', values, 2, ([items]) => Array.isArray(items));
    return list.filter(item => item !== value);
  },
});

const resolveArgument = (argument, scope) => (typeof argument === 'string' && argument.startsWith('$') ? lookup(scope, argument.slice(1)) : argument);

// Evaluates card.derive in declaration order; each value can use the ones declared before it.
export function evaluateDerived(derive = {}, scope = {}) {
  const out = { ...scope };
  for (const [name, spec] of Object.entries(derive)) {
    if (Object.hasOwn(out, name)) throw new BookletError('TEMPLATE_SYNTAX', `Derived value ${name} would replace an existing value`, { name });
    if (isRecord(spec) && Object.hasOwn(spec, 'fn')) {
      if (!Object.hasOwn(DERIVE_FUNCTIONS, spec.fn)) throw new BookletError('TEMPLATE_FUNCTION_NOT_ALLOWED', `Function is not allowed: ${spec.fn}`, { fn: spec.fn });
      if (!Array.isArray(spec.args) || Object.keys(spec).some(key => key !== 'fn' && key !== 'args')) {
        throw new BookletError('TEMPLATE_SYNTAX', `${name} needs {fn, args}`, { name });
      }
      out[name] = DERIVE_FUNCTIONS[spec.fn](...spec.args.map(argument => resolveArgument(argument, out)));
    } else {
      const value = renderTemplate(spec, out);
      out[name] = value === OMIT ? null : value;
    }
  }
  return out;
}
