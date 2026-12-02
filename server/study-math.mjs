import { studyQuestionDetails } from './study-title.mjs';
import { checkedPolynomialProblem, submittedNumbers } from './study-polynomial.mjs';
import { exactNumber } from './polynomial.mjs';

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

function mathNumber(value) {
  const [numerator, denominator] = String(value).split('/');
  if (!denominator) return numerator;
  const sign = numerator.startsWith('-') ? '-' : '';
  return sign + '\\frac{' + numerator.replace(/^-/, '') + '}{' + denominator + '}';
}

function matchesNumber(input, exact) {
  const match = typeof input === 'string' && input.trim().match(/^(-?\d{1,16})(?:\/([1-9]\d{0,15}))?$/u);
  return match && fraction(BigInt(match[1]), BigInt(match[2] ?? 1)) === exact;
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
      valid: limitRule && g(f(start)) === 2 && g(f(end)) === 2 && g(f(single)) === 1
    };
  });
  const solutions = candidates.filter(candidate => candidate.integralZero && candidate.valid);
  return solutions.length === 1 ? {candidates, solution: solutions[0]} : null;
}

export function checkedStudyProblem(messages) {
  const questions = messages.filter(({role}) => role === 'user').map(({content}) => studyQuestionDetails(content));
  const latest = questions.at(-1);
  const latestText = latest?.response || latest?.description;
  for (let index = questions.length - 1; index >= 0; index--) {
    const {context, description} = questions[index];
    const source = context || description;
    const cubic = cubicConditions(source);
    if (cubic) {
      const result = solveCubic(cubic);
      return result && {type: 'cubic-conditions', ...cubic, ...result, latest: latestText};
    }
    const polynomial = checkedPolynomialProblem(source, index === 0 || Boolean(context));
    if (polynomial) return {...polynomial, latest: latestText};
  }
  return null;
}

export const cubicTopics = ['start', 'distance', 'equal-values', 'integral', 'candidate', 'complete'];

export function submittedCubicNumber(problem) {
  const [value] = submittedNumbers(problem) ?? [];
  if (value) return {value: exactNumber(value), root: false};
  const [root] = submittedNumbers(problem, 'α|알파') ?? [];
  return root && {value: exactNumber(root), root: true};
}

export function checkedCubicPlan({source}) {
  return {
    problem: source, method: '도함수의 두 실근과 정적분',
    reason: '닫힌구간에서 실근을 세는 조건과 두 함숫값의 차를 연결해요.',
    alternative: null,
    steps: [
      {title: '두 실근의 간격', goal: '실근 사이의 거리 결정', action: '구간의 양 끝에서 실근 개수 비교', check: '좌우 극한의 합 확인'},
      {title: '두 함숫값의 관계', goal: '두 함숫값 연결', action: '두 실근을 함께 포함하는 구간의 시작점 찾기', check: '두 함숫값이 작은 근과 같은지 확인'},
      {title: '정적분으로 조건 세우기', goal: '작은 실근에 대한 방정식 세우기', action: '도함수를 인수분해하고 두 함숫값의 차를 적분으로 표현', check: '정적분값이 0인지 확인'},
      {title: '원래 조건에 후보 대입', goal: '작은 실근 결정', action: '나머지 함수값으로 구간 안의 실근 개수 비교', check: '조건을 모두 만족하는 후보 확인'},
      {title: '요구하는 함숫값 계산', goal: '문제에서 묻는 값 구하기', action: '알고 있는 함숫값에 정적분 더하기', check: '처음 조건에 대입'}
    ]
  };
}

export function checkedCubicReply(problem, calculation) {
  const {kind, root, value} = calculation ?? {};
  if (!cubicTopics.includes(kind)) return null;
  const {start, end, single, target, width, numerator, denominator, candidates, solution} = problem;
  if (kind === 'complete') {
    if (!matchesNumber(root, solution.root) || !matchesNumber(value, solution.value)) return null;
  } else if (root !== null || (kind === 'distance' ? !matchesNumber(value, String(width)) : value !== null)) {
    return null;
  }
  if (kind === 'candidate') {
    const submitted = submittedCubicNumber(problem);
    if (submitted?.root) {
      return submitted.value === solution.root ? '맞아요. 제출한 값은 원래 조건을 모두 만족하는 작은 근이에요.' :
        '제시한 값은 작은 근의 조건을 모두 만족하지 않아요. 두 함숫값이 같다는 식과 \\(g(f(' + single + '))=1\\)에 다시 대입해 보세요.';
    }
    if (submitted) {
      return submitted.value === solution.value ? '맞아요. 원래 조건으로 계산한 함숫값과 일치해요.' :
        '제시한 값은 구하려는 함숫값과 달라요. \\(f(' + start + ')\\)에 그 지점부터 \\(' + target +
          '\\)까지 도함수를 적분한 값을 더했는지 확인하고 다시 계산해 보세요.';
    }
  }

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
  const replies = {
    start: '먼저 \\(g(f(' + start + '))=2\\)가 뜻하는 바를 보세요. 길이 ' + width + '인 닫힌구간에 도함수의 두 실근이 모두 들어가요. 구간을 움직일 때 실근이 들어오는 순간에 좌우 극한을 비교해 보세요.',
    distance: distance + ' 두 근을 모두 담는 길이 ' + width + '인 구간의 시작점은 어디일까요?',
    'equal-values': '이 관계는 길이가 같은 닫힌구간에 두 실근을 넣는 조건에서 따라와요. ' + distance + ' ' + equality,
    integral: '맞아요. ' + equality + ' ' + integral + ' 적분식을 전개해서 작은 근이 될 수 있는 값을 찾아보세요.',
    candidate: '적분값이 0이 되는 후보를 구했다면 각 후보로 \\(f(' + single + ')\\)를 계산해 보세요. 그 값에서 시작하는 닫힌구간에 두 실근 중 몇 개가 들어가는지 확인해 보세요.',
    complete: [distance, equality + ' ' + integral, candidate, final].join('\n\n')
  };
  return replies[kind];
}
