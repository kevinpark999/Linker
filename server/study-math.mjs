import { studyQuestionDetails } from './study-title.mjs';
import { checkedPolynomialProblem } from './study-polynomial.mjs';

function normalizedProblem(source) {
  return source.normalize('NFKC')
    .replaceAll('**', '').replace(/\$/gu, '')
    .replace(/\\(?:left|right|quad|[,;!()[\]])/gu, '')
    .replace(/\\(?:dfrac|tfrac|frac)\s*\{(-?\d+)\}\s*\{(\d+)\}/gu, '$1/$2')
    .replace(/\\frac\s*(\d)\s*(\d)/gu, '$1/$2')
    .replace(/\\(?:rightarrow|to)/gu, '→').replace(/\\(?:leqslant|leq|le)/gu, '≤')
    .replace(/\\lim(?=_)/gu, 'lim')
    .replace(/\^\{([+-])\}/gu, '^$1')
    .replace(/[−′’]/gu, symbol => symbol === '−' ? '-' : "'")
    .replace(/\s+/gu, '');
}

function cubicConditions(source) {
  const [definition, firstLabel, limit, secondLabel, counts, ...extra] = normalizedProblem(source).split(/\(([가나])\)/u);
  if (firstLabel !== '가' || secondLabel !== '나' || extra.length) return null;
  const given = definition.match(/^(?:\d{1,3}[.)])?최고차항의계수가(-?\d{1,3})(?:\/(\d{1,3}))?인삼차함수f\(x\)와실수t에대하여(?:방정식)?f'\(x\)=0[이가]?닫힌구간\[t,t\+(\d{1,2})\]에서(?:갖는|가지는)실근의개수를g\(t\)라할때,?함수g\(t\)는다음조건을만족시킨다\.?$/u);
  const limitRule = /^모든실수a에대하여lim_\{t→a\^?([+-])\}g\(t\)\+lim_\{t→a\^?(?!\1)[+-]\}g\(t\)(?:≤|<=)2(?:이다)?\.?$/u;
  const inputs = counts.match(/^g\(f\((-?\d{1,3})\)\)=g\(f\((-?\d{1,3})\)\)=2[,.;]g\(f\((-?\d{1,3})\)\)=1[.,]?f\((-?\d{1,3})\)(?:의값을)?구하시오\.?(?:\[\d점\])?$/u);
  if (!given || !limitRule.test(limit) || !inputs) return null;

  const [, numerator, denominator = '1', window] = given;
  const [, start, end, single, target] = inputs.map(Number);
  const width = Number(window);
  if (!Number(numerator) || !Number(denominator) || !width || start === end) return null;
  return {source, numerator: BigInt(numerator), denominator: BigInt(denominator), width, start, end, single, target};
}

function fraction(numerator, denominator) {
  let a = numerator < 0n ? -numerator : numerator;
  let b = denominator;
  while (b) [a, b] = [b, a % b];
  const divisor = denominator / a;
  return divisor === 1n ? String(numerator / a) : numerator / a + '/' + divisor;
}

export function mathNumber(value) {
  const [numerator, denominator] = String(value).split('/');
  if (!denominator) return numerator;
  const sign = numerator.startsWith('-') ? '-' : '';
  return sign + '\\frac{' + numerator.replace(/^-/, '') + '}{' + denominator + '}';
}

function solveCubic(problem) {
  const {numerator, denominator, width, start, end, single, target} = problem;
  // With root gap w, the average of (x-a)(x-a-w) over [start,end] is
  // (midpoint-a-w/2)^2 + (end-start)^2/12 - w^2/4. Solve for 6*a.
  const radicand = 9 * width ** 2 - 3 * (end - start) ** 2;
  const offset = Math.sqrt(radicand);
  if (!Number.isInteger(offset)) return null;
  const center = 3 * (start + end - width);
  const roots = offset ? [center - offset, center + offset] : [center];
  const scale = 432n * denominator;
  const candidates = roots.map(scaledRoot => {
    const left = BigInt(scaledRoot);
    const right = left + 6n * BigInt(width);
    // Evaluate the primitive with z=6*x and a common positive denominator.
    const primitive = x => {
      const z = 6n * BigInt(x);
      return numerator * (2n * z ** 3n - 3n * (left + right) * z ** 2n + 6n * left * right * z);
    };
    const constant = left * (scale / 6n) - primitive(start);
    const f = x => primitive(x) + constant;
    const intervalRoots = [left, right].map(root => root * (scale / 6n));
    const window = BigInt(width) * scale;
    const g = t => intervalRoots.filter(root => t <= root && root <= t + window).length;
    const endpoints = intervalRoots.flatMap(root => [root - window, root]);
    const limitRule = endpoints.every(t => intervalRoots.reduce((sum, root) => {
      const before = root - window < t && t <= root;
      const after = root - window <= t && t < root;
      return sum + Number(before) + Number(after);
    }, 0) <= 2);
    return {
      root: fraction(left, 6n), otherRoot: fraction(right, 6n),
      integralZero: f(end) === f(start), singleValue: fraction(f(single), scale),
      singleCount: g(f(single)), value: fraction(f(target), scale),
      change: fraction(f(target) - f(start), scale),
      primitiveStart: fraction(primitive(start), scale), primitiveTarget: fraction(primitive(target), scale),
      valid: limitRule && g(f(start)) === 2 && g(f(end)) === 2 && g(f(single)) === 1
    };
  });
  const solutions = candidates.filter(candidate => candidate.integralZero && candidate.valid);
  return solutions.length === 1 ? {candidates, solution: solutions[0]} : null;
}

function parseProblem(source) {
  const cubic = cubicConditions(source);
  if (cubic) {
    const result = solveCubic(cubic);
    return result && {type: 'cubic-conditions', ...cubic, ...result};
  }
  return checkedPolynomialProblem(source, true);
}

export function studyProblemContext(messages, previous) {
  const first = studyQuestionDetails(messages[0].content);
  const {description, response} = studyQuestionDetails(messages.at(-1).content);
  const saved = previous?.problemSource;
  const source = (saved === true ? previous.plan?.problem : saved) ??
    (first.context || first.description).split(/\[(?:학생 필기|첨부 풀이)\]/u, 1)[0].trimEnd();
  return {source, latest: response || description};
}

export function checkedStudyProblem(source) {
  return source ? parseProblem(source) : null;
}

export function verifiedCubicSolution(problem) {
  const {start, end, single, target, width, numerator, denominator, candidates, solution} = problem;
  const coefficient = mathNumber(fraction(3n * numerator, denominator));
  const integralCandidates = candidates.filter(candidate => candidate.integralZero);
  const roots = integralCandidates.map(candidate => mathNumber(candidate.root)).join(', ');
  const factors = integralCandidates.map(({root}) => {
    if (root === '0') return '\\alpha';
    return '(\\alpha' + (root.startsWith('-') ? '+' + mathNumber(root.slice(1)) : '-' + mathNumber(root)) + ')';
  });
  const integralCoefficient = mathNumber(fraction(3n * numerator * BigInt(end - start), denominator));
  const integralValue = integralCoefficient + (factors.length === 1 ? '{' + factors[0] + '}^2' : factors.join(''));
  const countChecks = integralCandidates.map(candidate =>
    '\\(\\alpha=' + mathNumber(candidate.root) + '\\)이면 \\(f(' + single + ')=' + mathNumber(candidate.singleValue) +
    '\\)이고 \\(g(f(' + single + '))=' + candidate.singleCount + '\\)입니다.').join(' ');
  const distance = '\\(g(f(' + start + '))=2\\)이므로 길이 ' + width + '인 닫힌구간에 두 실근이 들어가 간격은 ' + width +
    ' 이하예요. 간격이 더 짧으면 큰 근이 구간으로 들어오는 순간 양쪽 극한이 1과 2가 되어 (가)에 어긋나요. 따라서 간격은 정확히 ' + width + '예요.';
  const equality = '작은 근을 \\(\\alpha\\)라 하면 두 근을 함께 포함하는 시작점은 \\(\\alpha\\) 하나예요. ' +
    '\\(g(f(' + start + '))=g(f(' + end + '))=2\\)이므로 \\(f(' + start + ')=f(' + end + ')=\\alpha\\)입니다.';
  const integral = '\\(f\\prime(x)=' + coefficient + '(x-\\alpha)(x-\\alpha-' + width + ')\\)이고, 두 함숫값이 같으므로 ' +
    '\\(\\int_{' + start + '}^{' + end + '} f\\prime(x)\\,dx=0\\)입니다.';
  const candidate = '두 끝에서 원시함수 값을 빼면 \\(' + integralValue + '\\)입니다. 이 값이 0이므로 \\(\\alpha=' + roots + '\\)입니다. ' + countChecks +
    ' (나)의 마지막 조건을 만족하는 작은 근은 \\(' + mathNumber(solution.root) + '\\)입니다.';
  const final = '따라서 도함수의 두 근은 \\(' + mathNumber(solution.root) + ', ' + mathNumber(solution.otherRoot) + '\\)이고, ' +
    '\\(g(f(' + start + '))=g(f(' + end + '))=2\\)도 확인됩니다. \\(f(' + start + ')=' + mathNumber(solution.root) +
    '\\)에서 \\(' + start + '\\)부터 \\(' + target + '\\)까지 도함수를 적분해 더하면 \\(f(' + target + ')=' + mathNumber(solution.value) + '\\)입니다.';
  return [distance, equality + ' ' + integral, candidate, final].join('\n\n');
}
