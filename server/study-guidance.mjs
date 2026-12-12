import { equal, exactNumber } from './polynomial.mjs';
import { checkDiscriminant, checkRoot, discriminantOf, readCandidates } from './study-polynomial.mjs';

export const verificationTargets = [
  'equation-root', 'discriminant', 'upper-bound', 'lower-bound', 'upper', 'lower',
  'distance', 'distance-limit', 'root-candidate', 'root', 'final'
];

function hasLiteral(question, literal) {
  const numericPart = /[0-9０-９/+\-−±√{}^]/u;
  for (let offset = question.indexOf(literal); offset !== -1; offset = question.indexOf(literal, offset + 1)) {
    const end = offset + literal.length;
    const left = question[offset - 1] ?? '';
    const right = question[end] ?? '';
    if (!numericPart.test(left) && !numericPart.test(right) &&
        !(left === '.' && /\d/u.test(question[offset - 2] ?? '')) &&
        !(right === '.' && /\d/u.test(question[end + 1] ?? ''))) return true;
  }
  return false;
}

function valueCheck(problem, target) {
  if (problem.type === 'equation' || problem.type === 'bounded-area') {
    if (target === 'equation-root') return candidate => checkRoot(problem, candidate);
    if (target === 'discriminant' && problem.difference.length === 3) {
      const expected = discriminantOf(problem.difference);
      return candidate => checkDiscriminant(expected, candidate);
    }
  }
  if (problem.type === 'definite-integral' || problem.type === 'bounded-area') {
    const expected = {
      'upper-bound': problem.upper, 'lower-bound': problem.lower,
      upper: problem.upperValue, lower: problem.lowerValue, final: problem.value
    }[target];
    if (expected) return candidate => !candidate.factor && equal(candidate, expected);
  }
  if (problem.type === 'cubic-conditions') {
    const values = {
      distance: [String(problem.width)], 'distance-limit': [String(problem.width)],
      'root-candidate': problem.candidates.filter(candidate => candidate.integralZero).map(candidate => candidate.root),
      root: [problem.solution.root], final: [problem.solution.value]
    }[target];
    if (values) return candidate => !candidate.factor && values.includes(exactNumber(candidate));
  }
  return null;
}

export function verifySubmittedValues(problem, question, {target, values}) {
  if (!problem || !verificationTargets.includes(target) || !Array.isArray(values) ||
      !values.length || values.length > 8) return null;
  const check = valueCheck(problem, target);
  if (!check) return null;
  const results = [];
  const submitted = [];
  try {
    for (const literal of values) {
      if (typeof literal !== 'string' || !literal.trim() || literal.length > 80 || !hasLiteral(question, literal.trim())) return null;
      const candidates = readCandidates(literal);
      if (!candidates) return null;
      const matches = candidates.map(check);
      if (matches.includes(null)) return null;
      submitted.push(...candidates);
      results.push({literal, matches});
    }
  } catch (error) {
    if (error instanceof RangeError) return null;
    throw error;
  }
  const matches = results.flatMap(result => result.matches);
  const outcome = matches.every(Boolean) ? 'correct' : matches.some(Boolean) ? 'partial' : 'incorrect';
  const verification = {target, outcome, results};
  if (target === 'equation-root' && outcome === 'correct') {
    // For a quadratic with irrational roots the sign of the radical distinguishes
    // the two branches even when the student writes equivalent radicals differently.
    const distinct = new Set(submitted.map(value => value.factor ? (value.factor.n > 0n ? '+' : '-') : exactNumber(value)));
    verification.allRootsFound = problem.answer !== 'all-real' && distinct.size === (problem.roots?.length ?? 2);
  }
  return verification;
}

// A candidate, its count and the selected root are different quantities. Only
// certify a complete comparison when every claimed pair agrees with the source.
export function verifiedRootSelection(problem, prior, answer) {
  if (problem?.type !== 'cubic-conditions' || !/몇\s*개|개수/u.test(prior)) return false;
  const compact = text => text.normalize('NFKC').replace(/\\alpha/gu, 'α').replaceAll('−', '-')
    .replace(/\\(?:left|right|[()[\]])|[\s$]/gu, '');
  const prompt = compact(prior);
  if (!prompt.includes('g(f(' + problem.single + '))') || !prompt.includes('근')) return false;
  const parts = compact(answer).split(/[,，]|(?:이?라서|이?므로|이?니까|따라서|그래서)/u).filter(Boolean);
  const candidates = problem.candidates.filter(c => c.integralZero);
  if (parts.length !== candidates.length + 1) return false;
  const conclusion = parts.pop().match(/^([a-zα-ω])=(-?\d+(?:\/\d+)?)(?:이에요|예요|입니다|이다|요)?[.!]?$/u);
  if (!conclusion || conclusion[2] !== problem.solution.root) return false;
  const remaining = new Map(candidates.map(c => [c.root, c.singleCount]));
  for (const part of parts) {
    const pair = part.match(/^([a-zα-ω])=(-?\d+(?:\/\d+)?)(?:이면|면|일때|인경우)(\d+)개$/u);
    if (!pair || pair[1] !== conclusion[1] || !prompt.includes(pair[1] + '=' + pair[2]) ||
        remaining.get(pair[2]) !== Number(pair[3])) return false;
    remaining.delete(pair[2]);
  }
  return remaining.size === 0;
}
