import {
  add, addPolynomials, divide, equal, evaluatePolynomial, exactNumber, multiply, negate, one, rational,
  readNumber, readPolynomial, texNumber, texPolynomial, zero
} from './polynomial.mjs';

const superscript = '⁰¹²³⁴⁵⁶⁷⁸⁹';
const subscript = '₀₁₂₃₄₅₆₇₈₉';
const digits = (text, alphabet) => Array.from(text, letter => {
  const digit = alphabet.indexOf(letter);
  return digit < 0 ? '-' : digit;
}).join('');

function normalizeSource(source) {
  return source.trim().replace(/^(?:\*\*)?\d{1,3}[.)](?:\*\*)?\s+/u, '')
    .replace(/∫([₋₀-₉]+)([⁻⁰¹²³⁴⁵⁶⁷⁸⁹]+)/gu, (_, lower, upper) =>
      '∫_{' + digits(lower, subscript) + '}^{' + digits(upper, superscript) + '}')
    .replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]+/gu, text => '^' + digits(text, superscript))
    .normalize('NFKC')
    .replaceAll('**', '').replace(/\$/gu, '').replace(/[−–]/gu, '-')
    // Keep the boundary in plain text before "10 x" and "1 0x" become indistinguishable.
    .replace(/(∫\s*_\s*(?:\{[^{}]+\}|-?\d+)\s*\^\s*)(-?\d+)(?=\s)/gu, '$1{$2}')
    .replace(/(\\int\s*_\s*(?:\{[^{}]+\}|-?\d+)\s*\^\s*)(\d)(?=\s|\\[,;! ])/gu, '$1{$2}')
    .replace(/\\(?:left|right|quad|[,;!()[\]])/gu, '')
    .replace(/\\(?:cdot|times)|[·×]/gu, '*').replace(/\\int/gu, '∫')
    .replace(/([a-z)])\^\{(\d{1,2})\}/gu, '$1^$2')
    .replace(/\\(?:dfrac|tfrac|frac)\s*\{([^{}]+)\}\s*\{([^{}]+)\}/gu, '(($1)/($2))')
    .replace(/\\frac\s*(\d)\s*(\d)/gu, '($1/$2)')
    .replace(/\s+/gu, '').replace(/\[\d점\]$/u, '');
}

function equationParts(text, allowBare) {
  const framed = text.match(/^(?:다음)?방정식(.+?)(?:의(?:모든)?(?:실수해|실근|해|근)[을를]?구하시오|[을를]푸시오)[.!]?$/u)?.[1] ??
    text.match(/^(?:다음)?방정식의(?:모든)?(?:실수해|실근|해|근)[을를]?구하시오[.:](.+)$/u)?.[1];
  const body = framed ?? (allowBare ? text.replace(/[.!]$/u, '') : '');
  const sides = body.replace(/\^\{(\d{1,2})\}/gu, '^$1').split('=');
  if (sides.length !== 2) return null;
  const variables = [...new Set(body.match(/[a-z]/gu))];
  if (variables.length !== 1) return null;
  const [variable] = variables;
  const left = readPolynomial(sides[0], variable);
  const right = readPolynomial(sides[1], variable);
  if (!left || !right || left.length > 3 || right.length > 3) return null;
  const difference = addPolynomials(left, right.map(negate));
  return {variable, left, right, difference};
}

function integerSqrt(value) {
  if (value < 2n) return value;
  let current = 1n << BigInt(Math.ceil(value.toString(2).length / 2));
  let next = (current + value / current) / 2n;
  while (next < current) {
    current = next;
    next = (current + value / current) / 2n;
  }
  return current;
}

export function discriminantOf([c, b, a]) {
  return add(multiply(b, b), negate(multiply(rational(4n), multiply(a, c))));
}

export function checkDiscriminant(expected, candidate) {
  if (candidate.factor) return false;
  if (equal(candidate, expected)) return true;
  // Multiplying an equation by k multiplies its discriminant by k².
  // Without the student's transformed equation, a rational square ratio is inconclusive.
  if (!expected.n || !candidate.n || (expected.n < 0n) !== (candidate.n < 0n)) return false;
  const ratio = divide(candidate, expected);
  return integerSqrt(ratio.n) ** 2n === ratio.n && integerSqrt(ratio.d) ** 2n === ratio.d ? null : false;
}

function equationSolutions({left, right, difference}) {
  const [c, b = zero, a = zero] = difference;
  const verify = root => equal(evaluatePolynomial(left, root), evaluatePolynomial(right, root));
  if (!a.n && !b.n) return {answer: c.n ? 'none' : 'all-real'};
  if (!a.n) {
    const root = divide(negate(c), b);
    return verify(root) ? {roots: [root], answer: exactNumber(root)} : null;
  }
  const denominator = a.d * b.d * c.d;
  const [A, B, C] = [a, b, c].map(value => value.n * (denominator / value.d));
  const discriminant = B * B - 4n * A * C;
  const center = rational(-B, 2n * A);
  const scale = rational(1n, A < 0n ? -2n * A : 2n * A);
  if (discriminant < 0n) return {answer: 'none', discriminant};
  const square = integerSqrt(discriminant);
  if (square * square === discriminant) {
    const gap = multiply(scale, rational(square));
    const roots = square ? [add(center, negate(gap)), add(center, gap)] : [center];
    return roots.every(verify) ? {roots, discriminant, answer: roots.map(exactNumber).join(',')} : null;
  }
  // Substitute center ± scale*sqrt(discriminant) into the polynomial.
  // The rational part and the coefficient of the square root must both vanish.
  const constant = add(add(multiply(a, add(multiply(center, center), multiply(multiply(scale, scale), rational(discriminant)))),
    multiply(b, center)), c);
  const radical = multiply(scale, add(multiply(multiply(rational(2n), a), center), b));
  if (constant.n || radical.n) return null;
  return {center, scale, discriminant, answer: [exactNumber(center), exactNumber(scale), String(discriminant)].join(';')};
}

function boundValue(source) {
  if (/[a-z]/u.test(source)) return null;
  const value = readPolynomial(source);
  return value?.length === 1 ? value[0] : null;
}

function integralParts(text, allowBare) {
  const framed = text.match(/^(?:다음)?정적분(.+?)(?:의값을구하시오|[을를]계산하시오)[.!]?$/u)?.[1] ??
    text.match(/^(?:다음)?정적분의값을구하시오[.:](.+)$/u)?.[1];
  const body = framed ?? (allowBare ? text.replace(/[.!]$/u, '') : '');
  const [, lowerBraced, lowerPlain, upperBraced, upperPlain, integrand, variable] =
    body.match(/^∫_(?:\{([^{}]+)\}|(-?\d{1,3}))\^(?:\{([^{}]+)\}|(-?\d)(?!\d))(.+)d([a-z])$/u) ?? [];
  if (!variable) return null;
  const lower = boundValue(lowerBraced ?? lowerPlain);
  const upper = boundValue(upperBraced ?? upperPlain);
  const terms = readPolynomial(integrand.replace(/\^\{(\d{1,2})\}/gu, '^$1'), variable);
  if (!lower || !upper || !terms) return null;
  return integrate(variable, lower, upper, terms);
}

function integrate(variable, lower, upper, terms) {
  const primitive = [zero, ...terms.map((term, index) => divide(term, rational(BigInt(index + 1))))];
  const derivative = primitive.slice(1).map((term, index) => multiply(term, rational(BigInt(index + 1))));
  if (!terms.every((term, index) => equal(term, derivative[index]))) return null;
  const lowerValue = evaluatePolynomial(primitive, lower);
  const upperValue = evaluatePolynomial(primitive, upper);
  const value = add(upperValue, negate(lowerValue));
  return {variable, lower, upper, terms, primitive, lowerValue, upperValue, value, answer: exactNumber(value)};
}

function boundedArea(text) {
  const match = text.match(/^(?:두)?(?:곡선|직선|포물선)?y=([^=]+?)(?:과|와|,)(?:곡선|직선|포물선)?y=([^=]+?)(?:으로|로)둘러싸인부분의넓이를(?:구하시오|구하여라)[.!]?$/u);
  if (!match) return null;
  const equation = equationParts(match[1] + '=' + match[2], true);
  if (equation?.variable !== 'x' || equation.difference.length !== 3) return null;
  const roots = equationSolutions(equation)?.roots;
  if (roots?.length !== 2) return null;
  // A quadratic with two distinct roots is positive between them iff it opens downward.
  const terms = equation.difference[2].n < 0n ? equation.difference : equation.difference.map(negate);
  const integral = integrate('x', roots[0], roots[1], terms);
  return integral && {type: 'bounded-area', ...equation, ...integral};
}

export function checkedPolynomialProblem(source, allowBare) {
  if (source.length > 500) return null;
  const text = normalizeSource(source);
  try {
    const area = boundedArea(text);
    if (area) return {source, ...area};
    const equation = equationParts(text, allowBare);
    if (equation) {
      const solution = equationSolutions(equation);
      return solution && {type: 'equation', source, ...equation, ...solution};
    }
    const integral = integralParts(text, allowBare);
    return integral && {type: 'definite-integral', source, ...integral};
  } catch (error) {
    if (error instanceof RangeError) return null;
    throw error;
  }
}

const inline = formula => '\\(' + formula + '\\)';
export function readCandidates(literal) {
  const text = normalizeSource(literal).replace(/\\sqrt\{(\d+)\}/gu, '√$1').replaceAll('\\pm', '±')
    .replace(/^\(\((-?\d+)\)\/\((\d+)\)\)$/u, '$1/$2');
  const simple = readNumber(text);
  if (simple) return [simple];
  if (text.startsWith('±')) {
    const magnitude = readNumber(text.slice(1));
    if (magnitude && magnitude.n >= 0n) return [magnitude, negate(magnitude)];
  }
  const fraction = text.match(/^\(\(([^()]+)\)\/\((\d+)\)\)$/u) ??
    text.match(/^\(([^()]+)\)\/(\d{1,12})$/u) ?? text.match(/^([+±-]?\d*√\d+)\/(\d{1,12})$/u);
  const match = (fraction?.[1] ?? text).match(/^(?:(-?\d{1,12})(?=[+±-]))?([+±-]?)(\d{1,12})?√(\d{1,24})$/u);
  if (!match || fraction?.[2] && !BigInt(fraction[2])) return null;
  const denominator = BigInt(fraction?.[2] ?? 1);
  const offset = rational(BigInt(match[1] ?? 0), denominator);
  const radicand = BigInt(match[4]);
  const square = integerSqrt(radicand);
  const signs = match[2] === '±' ? [1n, -1n] : [match[2] === '-' ? -1n : 1n];
  return signs.map(sign => {
    const factor = rational(sign * BigInt(match[3] ?? 1), denominator);
    return square * square === radicand || !factor.n ? add(offset, multiply(factor, rational(square))) : {offset, factor, radicand};
  });
}

export function checkRoot(problem, candidate) {
  if (!candidate.factor) return equal(evaluatePolynomial(problem.left, candidate), evaluatePolynomial(problem.right, candidate));
  // At u+v√d each side has a rational part and a coefficient of √d.
  const {offset, factor, radicand} = candidate;
  const substitute = ([c, b = zero, a = zero]) => [
    add(evaluatePolynomial([c, b, a], offset), multiply(a, multiply(multiply(factor, factor), rational(radicand)))),
    multiply(factor, add(b, multiply(rational(2n), multiply(a, offset))))
  ];
  const left = substitute(problem.left), right = substitute(problem.right);
  return left.every((value, i) => equal(value, right[i]));
}

function equationText(problem) {
  const {left, right, difference, variable, answer, roots, discriminant, center, scale} = problem;
  const rearranged = '양변을 한쪽으로 옮기면 ' + inline(texPolynomial(difference, variable) + '=0') + '입니다.';
  if (answer === 'all-real') return rearranged + ' 모든 실수가 원래 식을 만족합니다.';
  if (answer === 'none') {
    return rearranged + (discriminant === undefined ? ' 좌변이 0이 아닌 상수이므로 실수 해가 없습니다.' :
      ' 판별식이 ' + inline(texNumber(discriminantOf(difference))) + '이므로 실근이 없습니다.');
  }
  if (!roots) {
    const formula = (center.n ? texNumber(center) : '') + '\\pm' + (equal(scale, one) ? '' : texNumber(scale)) + '\\sqrt{' + discriminant + '}';
    return rearranged + ' 근의 공식으로 구한 해는 ' + inline(variable + '=' + formula) + '입니다. 두 값을 대입하면 ' +
      '유리수 부분과 근호가 붙은 항의 계수가 각각 0이 되어 원래 식을 만족합니다.';
  }
  const checks = roots.map(root => inline(variable + '=' + texNumber(root)) + '일 때 양변이 모두 ' + inline(texNumber(evaluatePolynomial(left, root)))).join(', ');
  return rearranged + ' 해는 ' + inline(variable + '=' + roots.map(texNumber).join(',\\ ')) + '입니다. 원래 식에 대입하면 ' + checks + '입니다.';
}

function integralText(problem) {
  const {variable, lower, upper, terms, primitive, lowerValue, upperValue, value} = problem;
  const formula = '원시함수는 ' + inline('F(' + variable + ')=' + texPolynomial(primitive, variable)) + '입니다. 이를 미분하면 원래 피적분함수 ' +
    inline(texPolynomial(terms, variable)) + '가 됩니다.';
  const endpoints = inline('F(' + texNumber(upper) + ')=' + texNumber(upperValue)) + ', ' +
    inline('F(' + texNumber(lower) + ')=' + texNumber(lowerValue)) + '이므로 정적분값은 ' + inline(texNumber(value)) + '입니다.';
  return formula + ' 양 끝값을 대입하면 ' + endpoints;
}

export function verifiedPolynomialSolution(problem) {
  if (problem.type === 'bounded-area') {
    const {left, right, lower, upper, terms, value} = problem;
    const a = texNumber(lower), b = texNumber(upper);
    const equation = inline(texPolynomial(left, 'x') + '=' + texPolynomial(right, 'x'));
    const integral = '\\int_{' + a + '}^{' + b + '}(' + texPolynomial(terms, 'x') + ')\\,dx';
    return '두 식을 같게 놓고 ' + equation + '을 풀면 교점의 x좌표는 ' + inline('x=' + a + ',\\ ' + b) +
      '입니다. 두 근 사이에서 이차항의 계수가 음수인 이차식은 양수이므로 세로 길이는 ' + inline(texPolynomial(terms)) + '입니다.\n\n' +
      '위 함수에서 아래 함수를 뺀 값을 적분하면 넓이는 ' + inline(integral) + '입니다.\n\n' +
      integralText(problem) + '\n\n**정답** ' + inline(texNumber(value));
  }
  return problem.type === 'equation' ? equationText(problem) : integralText(problem);
}
