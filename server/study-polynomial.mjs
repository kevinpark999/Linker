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
    body.match(/^∫_(?:\{([^{}]+)\}|(-?\d{1,3}))\^(?:\{([^{}]+)\}|(-?\d))(.+)d([a-z])$/u) ?? [];
  if (!variable) return null;
  const lower = boundValue(lowerBraced ?? lowerPlain);
  const upper = boundValue(upperBraced ?? upperPlain);
  const terms = readPolynomial(integrand.replace(/\^\{(\d{1,2})\}/gu, '^$1'), variable);
  if (!lower || !upper || !terms) return null;
  const primitive = [zero, ...terms.map((term, index) => divide(term, rational(BigInt(index + 1))))];
  const derivative = primitive.slice(1).map((term, index) => multiply(term, rational(BigInt(index + 1))));
  if (!terms.every((term, index) => equal(term, derivative[index]))) return null;
  const lowerValue = evaluatePolynomial(primitive, lower);
  const upperValue = evaluatePolynomial(primitive, upper);
  const value = add(upperValue, negate(lowerValue));
  return {variable, lower, upper, terms, primitive, lowerValue, upperValue, value, answer: exactNumber(value)};
}

export function checkedPolynomialProblem(source, allowBare) {
  if (source.length > 500) return null;
  const text = normalizeSource(source);
  try {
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
const number = '[+-]?\\d{1,12}(?:\\.\\d{1,8}|/\\d{1,12})?';

const answerSuffix = /(?:[이가]?(?:(?:해|근)(?:인가요|예요|입니다)|맞나요)|인가요|예요|입니다|이에요|인것같아요|라고생각해요)?[?.!]?$/u;

function radicalCandidates(source, variable) {
  let text = source.replace(/\\sqrt\{(\d+)\}/gu, '√$1').replaceAll('\\pm', '±');
  if (!text.includes('√')) return null;
  text = text.replace(/^(?:제)?(?:정답|답)[은이]?/u, '').replace(answerSuffix, '');
  const values = [];
  for (let item of text.split(/,|또는|그리고|[와과]/u)) {
    item = item.replace(new RegExp('^' + variable + '(?:=|[은는이가])?', 'u'), '');
    const simple = readNumber(item);
    if (simple) { values.push(simple); continue; }
    item = item.replace(/^\(\(([^()]+)\)\/\((\d+)\)\)$/u, '($1)/$2');
    const fraction = item.match(/^\(([^()]+)\)\/(\d{1,12})$/u) ?? item.match(/^([+±-]?\d*√\d+)\/(\d{1,12})$/u);
    const match = (fraction?.[1] ?? item).match(/^(?:(-?\d{1,12})(?=[+±-]))?([+±-]?)(\d{1,12})?√(\d{1,12})$/u);
    if (!match || fraction?.[2] && !BigInt(fraction[2])) return null;
    const denominator = BigInt(fraction?.[2] ?? 1);
    const offset = rational(BigInt(match[1] ?? 0), denominator);
    const radicand = BigInt(match[4]);
    const square = integerSqrt(radicand);
    for (const sign of match[2] === '±' ? [1n, -1n] : [match[2] === '-' ? -1n : 1n]) {
      const factor = rational(sign * BigInt(match[3] ?? 1), denominator);
      values.push(square * square === radicand || !factor.n ? add(offset, multiply(factor, rational(square))) : {offset, factor, radicand});
    }
    if (values.length > 8) return null;
  }
  return values;
}

export function submittedNumbers(problem, alternateSubject, explicit = false) {
  const text = normalizeSource((problem.latest ?? '').replace(/\\sqrt\{(\d+)\}/gu, '√$1')).replace(/\(\((-?\d+)\)\/\((\d+)\)\)/gu, '$1/$2')
    .replace(/\\alpha(?![a-z])/gu, 'α');
  const subject = alternateSubject ?? {
    equation: problem.variable,
    'definite-integral': '(?:정적분값|적분값)',
    'cubic-conditions': 'f\\(' + problem.target + '\\)'
  }[problem.type];
  const item = '(?:(?:' + subject + ')(?:=|[은는이가])?)' + (explicit ? '' : '?') + number;
  const separator = /,|또는|그리고|[와과]/u;
  const list = problem.type === 'equation' ? '(?:(?:,|또는|그리고|[와과])' + item + '){0,3}' : '';
  const values = text.match(new RegExp('^(?:(?:제)?(?:정답|답)[은이]?)?(' + item + list + ')' + answerSuffix.source, 'u'))?.[1];
  if (!values) return !alternateSubject && problem.type === 'equation' ? radicalCandidates(text, problem.variable) : null;
  const candidates = values.split(separator).map(value => readNumber(value.match(new RegExp(number + '$', 'u'))?.[0]));
  return candidates.every(Boolean) ? candidates : null;
}

function checkRoot(problem, candidate) {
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

function equationText(problem, kind) {
  const {left, right, difference, variable, answer, roots, discriminant, center, scale} = problem;
  if (kind === 'start') {
    return '먼저 양변의 항을 한쪽으로 옮겨 같은 차수끼리 묶어 보세요. 그 식으로 찾은 해 후보 하나를 적어 볼까요?';
  }
  if (kind === 'candidate') {
    const candidates = submittedNumbers(problem);
    if (!candidates) return '후보를 원래 방정식의 양변에 각각 넣어 보세요. 확인할 값을 적어 주면 함께 검산할게요.';
    if (candidates.every(candidate => checkRoot(problem, candidate))) {
      const distinct = new Set(candidates.map(value => value.factor ? Math.sign(Number(value.factor.n)) : exactNumber(value)));
      const moreRoots = distinct.size < (roots?.length ?? (center ? 2 : 0));
      return '원래 식에 대입하면 양변이 같아요. 제출한 값은 식을 만족해요.' +
        (moreRoots ? ' 다른 해가 있는지도 확인해 보세요.' : '');
    }
    return '제출한 값 중 원래 식에 대입했을 때 양변이 다른 값이 있어요. 식을 정리할 때 부호를 확인하고 다시 풀어 보세요.';
  }
  const rearranged = '양변을 한쪽으로 옮기면 ' + inline(texPolynomial(difference, variable) + '=0') + '입니다.';
  if (answer === 'all-real') return rearranged + ' 모든 실수가 원래 식을 만족합니다.';
  if (answer === 'none') {
    return rearranged + (discriminant === undefined ? ' 좌변이 0이 아닌 상수이므로 실수 해가 없습니다.' :
      ' 판별식이 ' + inline(String(discriminant)) + '이므로 실근이 없습니다.');
  }
  if (!roots) {
    const formula = (center.n ? texNumber(center) : '') + '\\pm' + (equal(scale, one) ? '' : texNumber(scale)) + '\\sqrt{' + discriminant + '}';
    return rearranged + ' 근의 공식으로 구한 해는 ' + inline(variable + '=' + formula) + '입니다. 두 값을 대입하면 ' +
      '유리수 부분과 근호가 붙은 항의 계수가 각각 0이 되어 원래 식을 만족합니다.';
  }
  const checks = roots.map(root => inline(variable + '=' + texNumber(root)) + '일 때 양변이 모두 ' + inline(texNumber(evaluatePolynomial(left, root)))).join(', ');
  return rearranged + ' 해는 ' + inline(variable + '=' + roots.map(texNumber).join(',\\ ')) + '입니다. 원래 식에 대입하면 ' + checks + '입니다.';
}

function integralText(problem, kind) {
  const {variable, lower, upper, terms, primitive, lowerValue, upperValue, value} = problem;
  if (kind === 'start') {
    return '먼저 피적분함수를 항별로 적분해 보세요. 각 거듭제곱 항은 지수를 1 올리고 그 지수로 나누면 됩니다. ' +
      '적분상수를 0으로 둔 원시함수에 먼저 상한을 대입하면 얼마인가요?';
  }
  const formula = '원시함수는 ' + inline('F(' + variable + ')=' + texPolynomial(primitive, variable)) + '입니다. 이를 미분하면 원래 피적분함수 ' +
    inline(texPolynomial(terms, variable)) + '가 됩니다.';
  const endpoints = inline('F(' + texNumber(upper) + ')=' + texNumber(upperValue)) + ', ' +
    inline('F(' + texNumber(lower) + ')=' + texNumber(lowerValue)) + '이므로 정적분값은 ' + inline(texNumber(value)) + '입니다.';
  if (kind === 'complete') return formula + ' 양 끝값을 대입하면 ' + endpoints;
  const [candidate] = submittedNumbers(problem) ?? [];
  if (!candidate) return formula + ' 이 원시함수에 상한을 대입하면 얼마인가요?';
  if (equal(candidate, value)) return '맞아요. 상한에서의 원시함수 값에서 하한에서의 값을 뺀 결과예요.';
  if (equal(candidate, upperValue)) {
    return '그 값은 정적분값과 달라요. 상한을 대입했을 때 나오는 값이라, 하한을 대입한 값도 구해서 빼 보세요.';
  }
  return '제시한 값은 정적분값과 달라요. 상한과 하한을 원시함수에 각각 대입하고, 상한의 값에서 하한의 값을 빼는 순서를 확인해 다시 계산해 보세요.';
}

export function checkedPolynomialTurn(problem, calculation) {
  const {kind, root, value} = calculation;
  if (!['start', 'candidate', 'complete'].includes(kind) || root !== null) return null;
  if (kind === 'complete' ? value !== problem.answer : value !== null) return null;
  const equation = problem.type === 'equation';
  const labels = equation ? ['방정식 정리', '원래 식에 대입', '해 확인'] : ['원시함수 세우기', '양 끝값 대입', '정적분값 확인'];
  const plan = {
    problem: problem.source,
    method: equation ? '방정식의 양변에 해 후보 대입' : '원시함수의 양 끝값 계산',
    reason: equation ? '양변의 값이 같은지 확인해 해를 검산해요.' : '상한과 하한에서 원시함수 값을 계산해 검산해요.',
    alternative: null,
    steps: labels.map(title => ({title, goal: title, action: title, check: title}))
  };
  return {
    plan, reply: equation ? equationText(problem, kind) : integralText(problem, kind),
    step: {start: 1, candidate: 2, complete: 3}[kind], hintLevel: kind === 'complete' ? 0 : 1,
    status: kind === 'complete' ? 'complete' : 'guide'
  };
}
