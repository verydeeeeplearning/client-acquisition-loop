export const PROFILE_SCHEMA = 'cal-booklet-profile/v0.1';

const SUBSEGMENT_ALIASES = { general_restaurant: 'casual_dining', quick_delivery: 'quick_meal_delivery', pub_bar: 'pub' };
export const cardSubsegment = value => SUBSEGMENT_ALIASES[value] ?? value;

const HEX = /^#[0-9a-fA-F]{6}$/;
const ROLES = new Set(['primary', 'secondary']);
// Card values reach the renderer and the checks, so text slots take bounded strings and integer slots bounded integers.
// A slot may set its own min, max and max_length.
const LIMITS = Object.freeze({ min: 0, max: 10000, max_length: 60, text_max_length: 200 });

// Checks a customer profile against the slots a card reads. Every customer value must cite facts
// that exist in the profile; a declared slot without a value is reported as a fallback, not an error.
export function validateProfile(profile, card) {
  const errors = [];
  const fail = (code, path, message) => { errors.push({ code, path, message }); };
  if (profile?.schema !== PROFILE_SCHEMA) fail('PROFILE_SCHEMA', 'schema', `Profile schema must be ${PROFILE_SCHEMA}`);
  if (typeof profile?.is_fictional !== 'boolean') fail('PROFILE_FICTIONAL_FLAG', 'is_fictional', 'is_fictional must be true or false');

  const factIds = new Set();
  if (!Array.isArray(profile?.facts)) fail('PROFILE_FACT_INVALID', 'facts', 'facts must be a list');
  for (const [index, fact] of (Array.isArray(profile?.facts) ? profile.facts : []).entries()) {
    if (typeof fact?.id !== 'string' || !fact.id || typeof fact.text !== 'string' || !fact.text.trim()) fail('PROFILE_FACT_INVALID', `facts[${index}]`, 'Each fact needs an id and a text');
    else if (factIds.has(fact.id)) fail('PROFILE_FACT_DUPLICATE', `facts[${index}].id`, `Duplicate fact id ${fact.id}`);
    else factIds.add(fact.id);
  }
  const evidence = (ids, path) => {
    if (!Array.isArray(ids) || ids.length === 0) return fail('PROFILE_EVIDENCE_MISSING', path, 'A customer value needs at least one fact id');
    const unknown = ids.filter(id => !factIds.has(id));
    if (unknown.length) fail('PROFILE_FACT_UNKNOWN', path, `Unknown fact ids: ${unknown.join(', ')}`);
  };

  const values = profile?.values !== null && typeof profile?.values === 'object' ? profile.values : {};
  // declared: the card reads this value. Values that the card does not read keep the loose check (text or a number).
  const checkValue = (key, entry, spec, declared) => {
    const path = `values.${key}`;
    if (entry === null || typeof entry !== 'object') return fail('PROFILE_VALUE_INVALID', path, 'A value entry needs {value, fact_ids}');
    const { value } = entry;
    if (value === null || value === undefined || (typeof value === 'string' && !value.trim())) return fail('PROFILE_VALUE_EMPTY', `${path}.value`, 'The value is empty');
    if (spec.type === 'integer') {
      const [min, max] = [spec.min ?? LIMITS.min, spec.max ?? LIMITS.max];
      if (!Number.isInteger(value)) fail('PROFILE_TYPE', `${path}.value`, 'The value must be an integer');
      else if (value < min || value > max) fail('PROFILE_RANGE', `${path}.value`, `The value must be between ${min} and ${max}`);
    } else if (declared) {
      const maxLength = spec.max_length ?? LIMITS.max_length;
      if (typeof value !== 'string') fail('PROFILE_TYPE', `${path}.value`, 'The value must be text');
      else if (value.length > maxLength) fail('PROFILE_LENGTH', `${path}.value`, `The value must be at most ${maxLength} characters`);
    } else if (typeof value !== 'string' && !Number.isFinite(value)) fail('PROFILE_TYPE', `${path}.value`, 'The value must be text or a number');
    evidence(entry.fact_ids, `${path}.fact_ids`);
    if (spec.needs_text && (typeof entry.text !== 'string' || !entry.text.trim())) fail('PROFILE_TEXT_MISSING', `${path}.text`, 'This value needs the sentence that the booklet quotes');
    else if (declared && entry.text !== undefined && (typeof entry.text !== 'string' || entry.text.length > LIMITS.text_max_length)) {
      fail('PROFILE_LENGTH', `${path}.text`, `The quoted sentence must be text of at most ${LIMITS.text_max_length} characters`);
    }
  };

  const slots = card?.slots ?? {};
  const fallbacks = [];
  for (const [key, spec] of Object.entries(slots)) {
    if (!Object.hasOwn(values, key)) {
      if (spec.required) fail('PROFILE_REQUIRED_MISSING', `values.${key}`, `${key} is required by card ${card.id}`);
      else fallbacks.push(key);
      continue;
    }
    checkValue(key, values[key], spec, true);
    for (const other of spec.requires ?? []) {
      if (!Object.hasOwn(values, other)) fail('PROFILE_REQUIRES', `values.${other}`, `${key} is shown with ${other}, which is missing`);
    }
  }
  const unused = Object.keys(values).filter(key => !Object.hasOwn(slots, key));
  for (const key of unused) checkValue(key, values[key], {}, false);

  if (profile?.brand_design !== undefined && profile?.brand_design !== null) {
    const colors = profile.brand_design.colors;
    if (!Array.isArray(colors) || colors.length === 0) fail('PROFILE_BRAND_COLOR', 'brand_design.colors', 'brand_design needs at least one color');
    else {
      colors.forEach((color, index) => {
        const path = `brand_design.colors[${index}]`;
        if (!HEX.test(color?.hex ?? '')) fail('PROFILE_BRAND_COLOR', `${path}.hex`, 'A color must be #RRGGBB');
        if (!ROLES.has(color?.role)) fail('PROFILE_BRAND_COLOR', `${path}.role`, 'A color role must be primary or secondary');
        evidence(color?.fact_ids, `${path}.fact_ids`);
      });
      const primaries = colors.filter(color => color?.role === 'primary').length;
      if (primaries !== 1) fail('PROFILE_BRAND_COLOR', 'brand_design.colors', `Exactly one primary color is required, found ${primaries}`);
    }
  }
  return { ok: errors.length === 0, errors, fallbacks, unused };
}
