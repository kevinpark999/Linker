import { add, equal, exactNumber, multiply, negate, rational } from './polynomial.mjs';
import { checkRoot, readCandidates } from './study-polynomial.mjs';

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
      const [c, b, a] = problem.difference;
      const expected = add(multiply(b, b), negate(multiply(rational(4n), multiply(a, c))));
      return candidate => !candidate.factor && equal(candidate, expected);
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
  try {
    for (const literal of values) {
      if (typeof literal !== 'string' || !literal.trim() || literal.length > 80 || !hasLiteral(question, literal.trim())) return null;
      const candidates = readCandidates(literal);
      if (!candidates) return null;
      results.push({literal, matches: candidates.map(check)});
    }
  } catch (error) {
    if (error instanceof RangeError) return null;
    throw error;
  }
  const matches = results.flatMap(result => result.matches);
  const outcome = matches.every(Boolean) ? 'correct' : matches.some(Boolean) ? 'partial' : 'incorrect';
  return {target, outcome, results};
}
