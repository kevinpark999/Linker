import { add, equal, exactNumber, multiply, negate, rational, texNumber, texPolynomial } from './polynomial.mjs';
import { checkedPolynomialTurn, submittedNumbers } from './study-polynomial.mjs';
import { checkedCubicPlan, checkedCubicReply, submittedCubicNumber } from './study-math.mjs';

const stepForCubic = {start: 1, distance: 2, 'equal-values': 2, integral: 3, candidate: 4, complete: 5};

export const studyHelpRequested = text => /(?:^|[.!?。！？,\n])\s*(?:(?:어|음|아)[,.]?\s*)?(?:(?:그래도|아직도?|다시|계속|조금|좀|정말|잘)\s*)*(?:모르겠|힌트|어렵|헷갈|이해(?:가|는)?\s*(?:잘\s*)?안)/u.test(text) ||
  /(?:^|[.!?。！？,\n])\s*왜\s*(?:또\s*)?(?:똑같은|같은)\s*(?:말|설명|답변?)(?:만|을|를)?\s*(?:또\s*)?(?:하|해|반복)/u.test(text);

// Old records have the tutor's visible question, but no explicit answer target.
export function previousTarget(state, answer = '') {
  if (state?.expected !== undefined) return state.expected;
  if (/구간의 시작점은 어디|시작점은 어디/u.test(answer)) return 'root';
  if (/작은 근이 될 수 있는 값/u.test(answer)) return 'root-candidate';
  if (/확인할 값|다른 해가 있는지/u.test(answer)) return 'equation-root';
  if (/상한을 대입하면 얼마/u.test(answer)) return 'upper';
  if (/정적분값과 달라요/u.test(answer)) return 'final';
  return null;
}

function intermediate(problem) {
  const text = problem.latest.replace(/\s+/gu, '');
  if (problem.type === 'equation' && problem.difference.length === 3) {
    const [c, b, a] = problem.difference;
    if (/판별식/u.test(text) || problem.expected === 'discriminant' && !/정답|최종/u.test(text)) {
      return {target: 'discriminant', label: '판별식', subject: '판별식(?:의?값)?|D',
        value: add(multiply(b, b), negate(multiply(rational(4n), multiply(a, c)))),
        hint: '원래 식의 모든 항을 좌변에 모은 뒤 그 계수로 \\(b^2-4ac\\)를 계산해 보세요.'};
    }
  }
  if (problem.type !== 'definite-integral') return null;
  for (const [target, label, bound, value] of [
    ['upper', '상한', problem.upper, problem.upperValue], ['lower', '하한', problem.lower, problem.lowerValue]
  ]) {
    const point = 'F(' + exactNumber(bound) + ')';
    if (new RegExp('^' + label + '(?:[은는이가=]|얼마)', 'u').test(text) || problem.expected === target + '-bound' && submittedNumbers(problem)) {
      return {target: target + '-bound', subject: label, label, value: bound, hint: '원래 적분 기호의 위아래에 적힌 수를 다시 확인해 보세요.'};
    }
    const subject = point.replace(/[()]/gu, '\\$&') + '|' + label + '(?:에서의?값|값)?';
    const named = text.includes(point) || text.includes(label) && !text.includes(target === 'upper' ? '하한' : '상한');
    if (named || problem.expected === target && submittedNumbers(problem) && !/적분값|정답|최종/u.test(text)) {
      return {target, subject, label: label + '에서의 원시함수 값', value,
        hint: '적분상수를 0으로 둔 원시함수의 각 항에 ' + label + '을 넣고 부호를 다시 확인해 보세요.'};
    }
  }
  return null;
}

function moreHelp(problem, level) {
  const {variable, expected} = problem;
  if (problem.type === 'equation') {
    if (expected === 'discriminant') return level === 2 ? '먼저 일차항의 계수를 부호까지 적고 제곱해 보세요.' :
      '이차항과 상수항의 계수를 곱해 네 배 한 뒤, 일차항 계수의 제곱에서 빼 보세요.';
    if (level === 2) {
      const left = texPolynomial(problem.left, variable), right = texPolynomial(problem.right, variable);
      return '양변에서 우변을 빼면 \\(' + left + '-\\left(' + right + '\\right)=0\\)이에요. 우변을 묶은 괄호를 풀어 같은 차수끼리 모아 보세요.';
    }
    return problem.difference.length === 3 ?
      '정리한 이차식에서 이차항, 일차항, 상수항의 계수를 차례로 적고 판별식을 구해 보세요.' :
      '일차항과 상수항을 구분해 보세요. 일차항이 남으면 상수항을 반대편으로 옮기고 일차항의 계수로 나눠 보세요.';
  }
  if (problem.type === 'definite-integral') {
    if (expected === 'final') return level === 2 ? '상한과 하한을 넣은 결과를 서로 다른 줄에 적어 보세요.' :
      '상한을 넣은 식 뒤에 빼기 기호를 쓰고, 하한을 넣은 식 전체를 괄호에 묶어 빼 보세요.';
    const bound = expected === 'lower' ? problem.lower : problem.upper;
    const point = texNumber(bound);
    if (level === 2) return '각 항을 적분하고 적분상수를 0으로 두면 원시함수는 \\(F(' + variable + ')=' +
      texPolynomial(problem.primitive, variable) + '\\)예요. 이제 \\(' + variable + '=' + point + '\\)를 넣어 보세요.';
    const substituted = texPolynomial(problem.primitive, '\\left(' + point + '\\right)');
    return '원시함수의 모든 항에 끝값을 넣으면 \\(F(' + point + ')=' + substituted + '\\)예요. 각 항을 계산한 뒤 더해 보세요.';
  }
  const {width} = problem;
  const hints = {
    distance: ['구간의 양 끝에 두 근을 하나씩 놓아 보세요.', '두 근 사이가 구간보다 짧다고 놓고 구간을 옆으로 조금 옮겨, 양쪽에서 각각 실근이 몇 개인지 세어 보세요.'],
    root: [
      '예를 들어 두 근이 \\(3\\)과 \\(' + (3 + width) + '\\)라면 \\([3,' + (3 + width) + ']\\)에는 둘 다 들어가요. 구간을 오른쪽으로 1만큼 밀면 작은 근 3이 빠져요. 실제 문제에서 구간의 왼쪽 끝은 어느 근이어야 할까요?',
      '왼쪽 끝을 작은 근 \\(\\alpha\\)보다 왼쪽에 두면 오른쪽 끝이 큰 근 \\(\\alpha+' + width + '\\)에 못 미쳐요. 반대로 오른쪽에 두면 작은 근이 빠져요. 그러면 왼쪽 끝을 어디에 둬야 할까요?'
    ],
    'root-candidate': [
      '인수분해한 식에서 \\(u=x-\\alpha\\)라고 놓으면 두 인수의 곱은 \\(u(u-' + width + ')=u^2-' + width + 'u\\)예요. 앞에 곱해진 상수는 적분 밖에 두고, 두 항을 적분한 뒤 \\(u=x-\\alpha\\)를 다시 넣어 볼까요?',
      '두 인수를 곱한 식의 원시함수에 적분의 위끝과 아래끝을 각각 넣어 보세요. 위끝에서의 값에서 아래끝에서의 값을 뺀 식이 0이라는 조건으로 작은 근의 후보를 찾을 수 있어요.'
    ],
    'root-check': ['후보 하나를 골라 마지막 조건에 나오는 함숫값을 구해 보세요.', '그 함숫값을 구간의 왼쪽 끝으로 놓고, 도함수의 두 근 중 구간 안에 들어오는 근을 하나씩 확인해 보세요.'],
    final: ['이미 확인한 함숫값을 출발점으로 잡아 보세요.', '그 지점부터 문제에서 묻는 지점까지 도함수를 적분한 뒤 출발점의 함숫값에 더해 보세요.']
  };
  return (hints[expected] ?? hints.distance)[level - 2];
}

function helpCheckpoint({type, expected}) {
  if (type === 'equation') return expected === 'discriminant' ?
    '판별식에 넣을 계수 세 개를 찾는 것과 넣은 뒤 계산하는 것 중 어느 쪽에서 막혔나요?' :
    '양변을 한쪽으로 모으는 것과 모은 식에서 해를 구하는 것 중 어느 쪽에서 막혔나요?';
  if (type === 'definite-integral') return expected === 'final' ?
    '상한과 하한에서의 값을 각각 구하는 것과 두 값을 빼는 것 중 어느 쪽에서 막혔나요?' :
    '원시함수를 만드는 것과 원시함수에 끝값을 대입하는 것 중 어느 쪽에서 막혔나요?';
  const checkpoints = {
    distance: '구간에 들어 있는 근의 개수를 세는 것과 구간을 옮겼을 때 개수가 바뀌는 것 중 어느 쪽에서 막혔나요?',
    root: '두 근 사이의 거리를 구하는 것과 구간의 왼쪽 끝이 작은 근과 겹치는 이유 중 어느 쪽이 더 헷갈리나요?',
    'root-candidate': '두 함숫값의 차를 적분으로 쓰는 것과 그 적분식을 전개하는 것 중 어느 쪽에서 막혔나요?',
    'root-check': '후보로 함숫값을 구하는 것과 그 값으로 구간을 그려 근을 세는 것 중 어느 쪽에서 막혔나요?',
    final: '적분의 시작점과 끝점을 고르는 것과 적분값을 처음 함숫값에 더하는 것 중 어느 쪽에서 막혔나요?'
  };
  return checkpoints[expected] ?? checkpoints.distance;
}

export const askWhereStuck = '마지막으로 이해한 식이나 문장을 한 줄만 짚어 줄래요? 거기서 바로 다음 한 줄을 같이 볼게요.';

function answersIntervalStart(problem, previous) {
  if (previous?.status !== 'guide' || previous.step !== 2 ||
      (problem.expected != null && problem.expected !== 'root')) return false;
  const reply = problem.latest.normalize('NFKC').replace(/\\[()[\]]|[\s`]/gu, '');
  return /^(?:(?:네|아),?)?(?:(?:시작점|왼쪽끝)[은는이가=]?|t=)?(?:\\?alpha|α|알파|작은(?:실)?근)(?:이?(?:요|죠|예요|에요|인가요|맞나요|맞죠|같아요))?[.!?。！？]*$/iu.test(reply);
}

export function checkedGuidance(problem, previous, calculation, reveal, previousReply) {
  const cubic = problem.type === 'cubic-conditions';
  const part = intermediate(problem);
  const partValues = part && submittedNumbers(problem, part.subject);
  const partRequested = part && /^(?:판별식|[상하]한(?:을?\s*(?:넣은|대입한)|에서의?)?|F\(-?[\d/]+\))(?:의?\s*값)?(?:만|은|을|이)?\s*(?:알려\s*(?:줘|주세요)|얼마(?:인가요|예요))[.!?]?$/u.test(problem.latest);
  const submitted = cubic ? submittedCubicNumber(problem) : submittedNumbers(problem);
  const repeat = previous?.status === 'guide' && studyHelpRequested(problem.latest);
  const unclearAttempt = !submitted && !partValues && !partRequested && !repeat &&
    /맞(?:나요|는지)|제\s*답|(?:[=√]|답은|적분값이).*(?:인가요|같아요|맞죠|입니다)[.!?]?$|^-?\d[\d/.,\s]*[?!]?$/u.test(problem.latest);
  const intervalStartConfirmed = cubic && !reveal && !submitted && answersIntervalStart(problem, previous);
  if (intervalStartConfirmed) {
    calculation = {kind: 'integral', root: null, value: null};
  } else if (!reveal && (submitted || partValues || partRequested || repeat || unclearAttempt || calculation?.kind === 'complete')) {
    calculation = {kind: 'candidate', root: null, value: null};
  }
  if (!calculation) return null;
  const {kind} = calculation;
  let turn;
  if (cubic) {
    const reply = checkedCubicReply(problem, calculation, intervalStartConfirmed);
    if (!reply) return null;
    turn = {reply, plan: checkedCubicPlan(problem), step: stepForCubic[kind],
      hintLevel: kind === 'complete' ? 0 : 1, status: kind === 'complete' ? 'complete' : 'guide'};
  } else {
    turn = checkedPolynomialTurn(problem, calculation);
    if (!turn) return null;
  }
  if (kind === 'complete') return turn;
  if (intervalStartConfirmed) return {...turn, expected: 'root-candidate'};
  if (unclearAttempt) return {...turn, expected: problem.expected ?? null,
    reply: '제출한 값을 정확히 확인할 수 있도록 구한 양의 이름과 식을 함께 적어 주세요.'};
  if (partValues?.length === 1 || partRequested) {
    const candidate = partValues?.[0];
    const correct = candidate && equal(candidate, part.value);
    const reply = candidate ? (correct ? '맞아요. ' : '그 값은 ' + part.label + '과 달라요. ') :
      part.label + '은 \\(' + texNumber(part.value) + '\\)입니다. ';
    if (candidate && !correct) return {...turn, reply: reply + part.hint, expected: part.target};
    if (part.target.endsWith('-bound')) return {...turn, reply: reply + '적분상수를 0으로 두고 이 수를 원시함수에 대입하면 얼마인가요?', expected: part.target.replace('-bound', '')};
    if (part.target === 'upper') return {...turn, reply: reply + '같은 원시함수에 하한을 넣으면 얼마인가요?', expected: 'lower'};
    if (part.target === 'lower') return {...turn, reply: reply + '이제 상한에서의 값에서 하한에서의 값을 빼 보세요.', expected: 'final'};
    return {...turn, reply: reply + '이제 근의 공식에 계수를 넣어 해 후보를 구해 보세요.', expected: 'equation-root'};
  }
  if (repeat && !submitted) {
    const hintLevel = Math.min(3, previous.hintLevel + 1);
    const checkpoint = cubic && previous.step === 4 ? 'root-check' : problem.expected ??
      (cubic ? {1: 'distance', 2: 'root', 3: 'root-candidate', 5: 'final'}[previous.step] : null);
    const guidance = {...problem, expected: checkpoint};
    const question = helpCheckpoint(guidance);
    const reply = previous.hintLevel === 3 ? (previousReply === question ? askWhereStuck : question) : moreHelp(guidance, hintLevel);
    const expected = problem.type === 'equation' && previous.step === 1 && hintLevel === 3 && problem.difference.length === 3
      ? 'discriminant' : problem.expected;
    return {...turn, reply, step: previous.step, hintLevel, expected};
  }
  if (submitted && !problem.expected && !cubic &&
      !/[a-zA-Zα√]|정답|답|적분값|근|해/u.test(problem.latest)) {
    return {...turn, reply: '어느 값을 확인할까요? 구한 수와 함께 그 수가 나타내는 양을 적어 주세요.', expected: null};
  }
  if (cubic) {
    let expected = {start: 'distance', distance: 'root', 'equal-values': null, integral: 'root-candidate', candidate: 'root'}[kind];
    if (submitted) {
      expected = submitted.target;
      // A retry belongs to the question just asked, regardless of the model's topic.
      turn.step = {distance: 1, root: previous?.step === 2 ? 2 : 4, 'root-candidate': 3, final: 5}[expected] ?? previous?.step ?? turn.step;
      if (submitted.target === 'distance' && submitted.value === String(problem.width)) expected = 'root';
      if (submitted.target === 'root-candidate' && problem.candidates.some(c => c.root === submitted.value)) expected = 'root';
      if (submitted.target === 'root' && submitted.value === problem.solution.root) expected = 'final';
      if (expected !== submitted.target) turn.step = expected === 'final' ? 5 : submitted.target === 'distance' ? 2 : 4;
    }
    return {...turn, expected: expected ?? null};
  }
  return {...turn, expected: problem.type === 'equation' ? 'equation-root' : submitted ? 'final' : 'upper'};
}
