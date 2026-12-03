import { studyQuestionDetails } from './study-title.mjs';
import { checkedPolynomialProblem, submittedNumbers } from './study-polynomial.mjs';
import { exactNumber, readNumber, texPolynomial } from './polynomial.mjs';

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

function parseProblem(source) {
  const cubic = cubicConditions(source);
  if (cubic) {
    const result = solveCubic(cubic);
    return result && {type: 'cubic-conditions', ...cubic, ...result};
  }
  return checkedPolynomialProblem(source, true);
}

// Only a problem statement or an explicit correction can replace the active source.
// An ordinary line of student algebra is evidence about their work.
const correction = /(?:원래|(?:수정|정정)한)\s*(?:방정식|정적분|문제|식)(?:은|는|[:：])|(?:원문|문제|조건|수식|사진|식)(?:을|를|이|가)?\s*(?:정정|수정|잘못\s*(?:읽|인식))|^(?:정정|수정)\s*[:：]/u;

const fullStatement = /(?:구하시오|구하여라|구하세요|증명하시오|계산하시오|푸시오)[.!]?$|^[^가-힣]+=[^가-힣]+$/u;

function boundCorrection(text, source) {
  const edit = text.match(/(상한|하한)[은는이가을를]?\s*(?:-?[\d./]+\s*[이가]?\s*아니(?:라|고)\s*)?(-?[\d./]+?)\s*(?:(?:으)?로\s*(?:정정|수정|고쳐|바꿔).{0,12}|(?:예요|이에요|입니다))[.!]?$/u);
  if (!edit || !/아니라|아니고|정정|수정|고쳐|바꿔|잘못\s*읽/u.test(text)) return undefined;
  const problem = source && parseProblem(source);
  const value = readNumber(edit[2]);
  if (problem?.type !== 'definite-integral' || !value) return '';
  const lower = edit[1] === '하한' ? value : problem.lower;
  const upper = edit[1] === '상한' ? value : problem.upper;
  return '∫_{' + exactNumber(lower) + '}^{' + exactNumber(upper) + '}(' + texPolynomial(problem.terms, problem.variable) + ')d' + problem.variable;
}

function replacement(text, original) {
  const tail = text.split(correction).at(-1).split(/(?:이|가)?\s*아니(?:라|고)\s*/u).at(-1)
    .replace(/^(?:었어요|었네요|했어요|할게요?|합니다|해요|해주세요|주세요)?[.!:：,\s]*/u, '')
    .replace(/^(?:문제의?\s*식|방정식|적분식)(?:을|를)\s*/u, '')
    .replace(/(?:으)?로\s*(?:수정|정정|고쳐)(?:해\s*)?(?:줘|주세요|할게요)?[.!]?$/u, '')
    .replace(/(?:이에요|예요|입니다|였어요|이었어요)[.!]?$/u, '').trim();
  if (fullStatement.test(tail) && /[가-힣]/u.test(tail)) return tail;
  const replacementType = tail && parseProblem(tail)?.type;
  const oldType = original && (parseProblem(original)?.type ??
    (/^(?:다음\s*)?방정식/u.test(original) ? 'equation' : /^(?:다음\s*)?정적분/u.test(original) ? 'definite-integral' : null));
  if (replacementType && (!original || replacementType === oldType)) return tail;
  // A lone replacement equation cannot describe all conditions of a word problem.
  if (oldType === 'equation' && fullStatement.test(tail)) return tail;
  return '';
}

export function studyProblemContext(messages, previous) {
  const saved = previous?.problemSource;
  let source = saved === true ? previous.plan?.problem : saved;
  const questions = messages.filter(({role}) => role === 'user').map(({content}) => studyQuestionDetails(content));
  const inputs = saved === undefined ? questions : questions.slice(-1);
  let latest, changed;
  for (const {context, description, response} of inputs) {
    latest = response || description;
    const before = source;
    if (context || source === undefined) source = context || description;
    const replacedFormula = /^[^가-힣]*[²³^∫][^가-힣]*(?:이|가)?\s*아니(?:라|고)/u.test(latest);
    const editFormula = /[=∫].+(?:으)?로\s*(?:수정|정정|고쳐)/u.test(latest);
    const newBounds = boundCorrection(latest, source);
    if (newBounds !== undefined) source = newBounds;
    else if ((correction.test(latest) || replacedFormula || editFormula) && !/(?:어떻게|무엇|뭐|어디|왜|얼마)/u.test(latest)) source = replacement(latest, source);
    else if ((!source && (parseProblem(latest) || fullStatement.test(latest))) ||
        checkedPolynomialProblem(latest, false) || cubicConditions(latest)) source = latest;
    // Pre-upgrade checked plans already stored the literal student source.
    if (saved === undefined && before === undefined && questions.length > 1 &&
        ['방정식의 양변에 해 후보 대입', '원시함수의 양 끝값 계산', '도함수의 두 실근과 정적분'].includes(previous?.plan?.method) &&
        parseProblem(previous.plan.problem)) source = previous.plan.problem;
    changed = before !== undefined && source !== before;
  }
  const checked = source && parseProblem(source);
  return {source, latest, changed, followup: messages.length > 1 || Boolean(questions.at(-1)?.response),
    checked: checked ? {...checked, latest} : null};
}

export function checkedStudyProblem(messages) {
  return studyProblemContext(messages).checked;
}

export const cubicTopics = ['start', 'distance', 'equal-values', 'integral', 'candidate', 'complete'];

export function submittedCubicNumber(problem) {
  for (const [target, subject] of [['root', 'α|알파|시작점|작은근'], ['distance', '간격|거리'], ['final', 'f\\(' + problem.target + '\\)|최종값']]) {
    const [value] = submittedNumbers(problem, subject, true) ?? [];
    if (value) return {value: exactNumber(value), target: target === 'root' && problem.expected === 'root-candidate' &&
      /알파|α|\\alpha/u.test(problem.latest) ? 'root-candidate' : target};
  }
  const [value] = submittedNumbers(problem) ?? [];
  return value && {value: exactNumber(value), target: problem.expected};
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

export function checkedCubicReply(problem, calculation, intervalStartConfirmed) {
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
    if (submitted?.target === 'root') {
      return submitted.value === solution.root ? '맞아요. 제출한 값은 원래 조건을 모두 만족하는 작은 근이에요. 이제 문제에서 묻는 함숫값을 계산해 보세요.' :
        '제시한 값은 작은 근의 조건을 모두 만족하지 않아요. 두 함숫값이 같다는 식과 \\(g(f(' + single + '))=1\\)에 다시 대입해 보세요.';
    }
    if (submitted?.target === 'distance') {
      return submitted.value === String(width) ? '맞아요. 두 근을 모두 담는 닫힌구간의 시작점은 어디일까요?' :
        '그 간격은 조건에 맞지 않아요. 두 실근을 한 구간에 담을 때와 한쪽 끝을 조금 옮겼을 때를 비교해 보세요.';
    }
    if (submitted?.target === 'root-candidate') {
      return candidates.some(item => item.integralZero && item.root === submitted.value) ?
        '맞아요. 두 함숫값이 같아지는 후보예요. 이제 마지막 실근 개수 조건까지 만족하는 작은 근을 찾아보세요.' :
        '그 값은 두 함숫값이 같아지는 조건에 맞지 않아요. 도함수의 적분식에 다시 대입해 보세요.';
    }
    if (submitted?.target === 'final') {
      return submitted.value === solution.value ? '맞아요. 원래 조건으로 계산한 함숫값과 일치해요.' :
        '제시한 값은 구하려는 함숫값과 달라요. \\(f(' + start + ')\\)에 그 지점부터 \\(' + target +
          '\\)까지 도함수를 적분한 값을 더했는지 확인하고 다시 계산해 보세요.';
    }
    if (submitted) return '이 값은 어느 양을 구한 건가요? 작은 근, 두 근의 간격, 구하려는 함숫값 중 하나와 함께 적어 주세요.';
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
  const confirmedEquality = '왼쪽 끝은 작은 근 \\(\\alpha\\)예요. 두 시작점 \\(f(' + start + ')\\)과 \\(f(' + end +
    ')\\)이 같으니 \\(f(' + end + ')-f(' + start + ')=0\\)이에요.';
  const integral = '\\(f\\prime(x)=' + coefficient + '(x-\\alpha)(x-\\alpha-' + width + ')\\)이고, 두 함숫값이 같으므로 ' +
    '\\(\\int_{' + start + '}^{' + end + '} f\\prime(x)\\,dx=0\\)입니다.';
  const candidate = '두 끝에서 원시함수 값을 빼면 \\(' + integralValue + '\\)입니다. 이 값이 0이므로 \\(\\alpha=' + roots + '\\)입니다. ' + countChecks +
    ' (나)의 마지막 조건을 만족하는 작은 근은 \\(' + mathNumber(solution.root) + '\\)입니다.';
  const final = '따라서 도함수의 두 근은 \\(' + mathNumber(solution.root) + ', ' + mathNumber(solution.otherRoot) + '\\)이고, ' +
    '\\(g(f(' + start + '))=g(f(' + end + '))=2\\)도 확인됩니다. \\(f(' + start + ')=' + mathNumber(solution.root) +
    '\\)에서 \\(' + start + '\\)부터 \\(' + target + '\\)까지 도함수를 적분해 더하면 \\(f(' + target + ')=' + mathNumber(solution.value) + '\\)입니다.';
  const replies = {
    start: '먼저 \\(g(f(' + start + '))=2\\)가 뜻하는 바를 보세요. 길이 ' + width + '인 닫힌구간에 도함수의 두 실근이 모두 들어가요. 구간을 움직일 때 좌우 극한을 비교하면 두 실근 사이의 거리는 얼마일까요?',
    distance: distance + ' 작은 근을 \\(\\alpha\\)라고 하면 두 근을 모두 담는 길이 ' + width + '인 구간의 시작점은 어디일까요?',
    'equal-values': '이 관계는 길이가 같은 닫힌구간에 두 실근을 넣는 조건에서 따라와요. ' + distance + ' ' + equality,
    integral: '맞아요. ' + (intervalStartConfirmed ? confirmedEquality : equality) + ' ' + integral + ' 적분식을 전개해서 작은 근이 될 수 있는 값을 찾아보세요.',
    candidate: '적분값이 0이 되는 후보를 구했다면 각 후보로 \\(f(' + single + ')\\)를 계산해 보세요. 그 값에서 시작하는 닫힌구간에 실근이 하나만 들어가는 후보는 어느 쪽인가요?',
    complete: [distance, equality + ' ' + integral, candidate, final].join('\n\n')
  };
  return replies[kind];
}
