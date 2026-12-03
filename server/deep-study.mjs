import { cubicTopics } from './study-math.mjs';
import { askWhereStuck, checkedGuidance, studyHelpRequested } from './study-guidance.mjs';
import { studyQuestionDetails } from './study-title.mjs';

export const tutorInstructions = [
  '너는 수능 수학에서 학생이 스스로 다음 풀이를 이어가도록 돕는 과외교사다. 수학 용어는 한국 고등학교 교과서에서 쓰는 표현을 사용한다.',
  '첫 메시지가 [사고 모드 시작] 형식이면 description은 문제 설명, context는 첨부 자료에서 읽은 내용, response는 학생의 질문이나 학습 상태다. 이미 고른 시작 선택지를 다시 묻지 않는다.',
  '문제의 조건, 수식, 구할 값을 먼저 확인한다. 풀이에 필요한 기호나 조건이 빠졌거나 판독할 수 없으면 해당 부분만 물어보고 가정으로 채우지 않는다. 학생 풀이와 문제 원문을 구분한다.',
  '모순, 해가 없음, 또는 식이 성립할 수 없다고 판단하기 전에 원문 조건에서 식을 다시 세우고 실제로 계산한다. 변수의 값이 정해지지 않았다면 등식을 만족하는 값을 먼저 구한다. 얻은 값은 원래 식과 조건에 대입해 검산한다. 적분값이 0인지 판단할 때는 부호만 보고 단정하지 말고 원시함수의 양 끝 값의 차를 계산한다. 판독된 원문을 다시 확인해 달라는 요청으로 검산을 대신하지 않는다.',
  '문제마다 유효한 풀이 방법을 비교한다. 조건을 직접 쓰는지, 계산과 경우 분기가 얼마나 필요한지, 교육과정과 학생의 현재 풀이에 맞는지, 부호나 정의역 같은 실수가 생기기 쉬운지를 본다. 방법이 사실상 하나면 억지로 대안을 만들지 않는다. 학생의 방법이 타당하면 이어가고, 바꾸는 편이 뚜렷하게 유리한 경우에는 근거를 설명한다.',
  '선택한 풀이를 문제에 맞는 단계로 나눈다. 각 단계에는 문제 조건과 연결된 중간 목표, 써야 할 개념과 이유, 이 단계에서 할 계산, 다음으로 넘어가기 전에 확인할 결과를 둔다. 쉬운 문제는 한 단계도 가능하다.',
  '전체 문제를 처음부터 끝까지 풀 때 필요한 단계로 내부 계획을 만든 뒤 학생의 위치를 기록한다. 학생이 이미 마친 단계도 계획의 원래 위치에 유지한다. 예를 들어 학생이 교점을 이미 구했다면 내부 계획에는 교점 찾기를 유지하고, 학생에게는 어느 함수가 위인지 확인하는 방법을 자연스럽게 설명한다.',
  '학생이 처음부터 모르겠다고 하면 이미 주어진 조건과 구할 값을 짧게 짚고 1단계에서 어떤 관계를 먼저 세울지 알려 준다. 학생이 풀이를 올렸다면 조건과 계산을 확인해 처음 어긋난 곳이나 아직 해결하지 못한 곳부터 시작한다. 특정 계산에 대해 질문하면 그 계산에 바로 답한다. 근거 없이 막힌 단계를 단정하지 않는다. 위치를 모르면 학생이 마지막으로 만든 식을 물어보거나 어디까지 이해했는지 확인하는 질문 하나를 한다.',
  '안내는 현재 단계에서 왜 이런 생각을 하는지와 시도할 다음 행동 하나에 집중한다. 학생이 방법을 물으면 첫 힌트로 조건과 개념을 연결하고 그 단계의 계산과 결론은 학생이 시도할 수 있게 남긴다. 학생이 직전 힌트에서 계속 막히거나 계산 결과를 직접 요청하면 식이나 계산의 일부를 보여 준 다음, 필요하면 해당 단계의 계산을 설명한다. 학생이 현재 단계를 마쳤다는 근거가 있으면 다음 미완료 단계로 진행한다.',
  '학생이 값을 제출하거나 맞는지 물으면 후보 확인 요청으로 처리한다. 틀렸다면 제시한 값이 조건에 맞지 않는다고 알려 주고 다시 확인할 계산 하나를 짚는다. 정답이나 정답을 곧바로 얻을 수 있는 중간 계산 결과는 주지 않는다. 맞았다면 확인해 준다. 정답이나 전체 해설을 따로 요청하면 공개할 수 있다.'
].join('\n');

const textSchema = {type: 'string'};
const integerSchema = {type: 'integer'};
const objectSchema = properties => ({
  type: 'object',
  properties,
  required: Object.keys(properties),
  additionalProperties: false
});
const statuses = ['clarify', 'diagnose', 'guide', 'complete'];
const calculationSchema = objectSchema({
  kind: {type: 'string', enum: [...cubicTopics, 'contradiction']},
  root: {type: ['string', 'null']},
  value: {type: ['string', 'null']}
});
const alternativeSchema = objectSchema({method: textSchema, tradeoff: textSchema});
const planSchema = objectSchema({
  problem: textSchema,
  method: textSchema,
  reason: textSchema,
  alternative: {anyOf: [alternativeSchema, {type: 'null'}]},
  steps: {type: 'array', items: objectSchema({
    title: textSchema, goal: textSchema, action: textSchema, check: textSchema
  })}
});
const format = {
  type: 'json_schema',
  name: 'deep_study_turn',
  strict: true,
  schema: objectSchema({
    status: {type: 'string', enum: statuses},
    plan: {anyOf: [planSchema, {type: 'null'}]},
    step: integerSchema,
    hintLevel: integerSchema,
    reply: textSchema,
    title: textSchema,
    calculation: {anyOf: [calculationSchema, {type: 'null'}]}
  })
};

const storedPrefix = '[심층해석 기록 v1]\n';
const stateLabel = '[저장된 풀이 상태]';
const validText = (value, max) => typeof value === 'string' && Boolean(value.trim()) && value.length <= max;
const contradictionClaim = /조건(?:들)?(?:과|이|에)\s*(?:서로\s*)?모순(?:돼|되|이[에입])|해가\s*없|(?:0|영|제로)[이가]?\s*될\s*수\s*없|(?:원문|문제)\s*조건(?:이|에)\s*(?:잘못|오류)/u;
const finalAnswerLabel = /(?:^|[.!?\n]\s*)(?:따라서\s*)?(?:정답|최종\s*(?:답|값))\s*(?:은|이|[:：])/u;
export const unverifiedTutor = {status: 422, body: {error: '원래 조건에 대입해 계산 결과를 확인하지 못했어요. 이번 답변은 표시되지 않았어요.'}};

function cleanTutorText(text) {
  return text.replace(/(?:\u001B\[|\u009B)[0-?]*[ -/]*[@-~]/gu, '')
    .replaceAll('[?m', '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/gu, '');
}

const cleanTutorStrings = (_, value) => typeof value === 'string' ? cleanTutorText(value) : value;

const stageHeading = /^(?:\d+(?:\s*단계)?\s*\/\s*\d+\s*단계|\d+\s*단계|단계\s*\d+)(?:\s*[·:：–—-]\s*.+)?$/u;

function fractionHeading(label, plan) {
  const heading = label.match(/^([1-8])\s*\/\s*([1-8])(\s*[·:：–—-]\s*|\s+)(.+)$/u);
  if (!heading || Number(heading[1]) > Number(heading[2])) return false;
  const title = heading[4].trim();
  return plan?.steps.some(step => step.title === title) ||
    /^[가-힣][가-힣\sa-zA-Z\d()]{0,58}(?:하기|세우기|구하기|찾기|정리|대입|계산|확인|비교|적분|검산|분석|관계|판별|선택)$/u.test(title) ||
    /^[·:：–—-]$/u.test(heading[3].trim()) && /^[가-힣][^.!?=]{0,59}$/u.test(title);
}

function studentReply(answer, plan) {
  if (plan && answer.startsWith('풀이 방향 · ')) {
    const direction = ['풀이 방향 · ' + plan.method, legacyMethodExplanation(plan.method, plan.reason)];
    if (plan.alternative) {
      const {method, tradeoff} = plan.alternative;
      direction.push('다른 풀이 · ' + method, legacyMethodExplanation(method, tradeoff));
    }
    const prefix = direction.join('\n') + '\n\n';
    if (answer.startsWith(prefix)) answer = answer.slice(prefix.length);
  }

  const lines = answer.split(/\r?\n/u);
  const visible = lines.filter(line => {
    const label = line.trim().replace(/^(?:#{1,6}|[-*])\s+/u, '').replace(/^\*{1,2}(.+?)\*{1,2}$/u, '$1');
    return !stageHeading.test(label) && !fractionHeading(label, plan) && !/^(?:풀이 방향|다른 풀이)\s*·\s*/u.test(label) &&
      !plan?.steps.some(({title}) => label === title);
  });
  return (visible.length === lines.length ? answer : visible.join('\n').replace(/\n(?:[ \t]*\n){2,}/gu, '\n\n')).trim();
}

function validPlan(plan) {
  return validText(plan?.problem, 3000) && validText(plan.method, 80) && validText(plan.reason, 240) &&
    (plan.alternative == null || (validText(plan.alternative.method, 80) && validText(plan.alternative.tradeoff, 240))) &&
    Array.isArray(plan.steps) && plan.steps.length >= 1 && plan.steps.length <= 8 &&
    plan.steps.every(step => validText(step?.title, 60) && validText(step.goal, 200) &&
      validText(step.action, 240) && validText(step.check, 200));
}

function validState(state) {
  if (!statuses.includes(state?.status) || !Number.isInteger(state.step) || !Number.isInteger(state.hintLevel)) return false;
  if (state.status === 'clarify') return state.plan === null && state.step === 0 && state.hintLevel === 0;
  if (!validPlan(state.plan)) return false;
  if (state.status === 'diagnose') return state.step === 0 && state.hintLevel === 0;
  if (state.status === 'complete') return state.step === state.plan.steps.length && state.hintLevel === 0;
  return state.step >= 1 && state.step <= state.plan.steps.length && state.hintLevel >= 1 && state.hintLevel <= 3;
}

export function readTutorAnswer(stored) {
  if (stored.startsWith(storedPrefix)) {
    try {
      const {answer, state} = JSON.parse(stored.slice(storedPrefix.length), cleanTutorStrings);
      if (validText(answer, 4000) && validState(state)) return {answer: studentReply(answer, state.plan), state};
      if (validText(answer, 4000)) return {answer: studentReply(answer), state: null};
    } catch { /* An incomplete internal record must not expose the stored plan. */ }
    return {answer: '이전 설명을 불러올 수 없어요.', state: null};
  }
  return {answer: studentReply(cleanTutorText(stored)), state: null};
}

export function tutorAllowsSolution(question, checked) {
  const {description, response} = studyQuestionDetails(question);
  const text = (response || description).normalize('NFKC').replace(/\\[()[\]]|\s+/gu, '');
  if (/말고|말아|마세|싫|않|빼고|말자|주지|말아줘|힌트만|맞는지|맞나요/u.test(text)) return false;
  const requests = text.replace(/[.!?]+$/u, '').split(/[.!?]+/u);
  const target = checked?.type === 'cubic-conditions' ? 'f(' + checked.target + ')' : null;
  const direct = /^(?:검산을포함해|이문제의?|그냥)?(?:전체(?:해설|풀이)(?:과|와))?(?:최종(?:값|결과|답)|정답|답|전체해설|전체풀이|모든해|실근|해)(?:(?:만|도|좀|을|를)*(?:알려|말해|보여|설명해|구해)(?:줘|주세요|주라|달라)|만|(?:은|는|이|가)?(?:얼마인가요|뭐예요|무엇인가요))?$/u;
  return requests.every(part => direct.test(part) || /^(?:이문제를?|그냥)?(?:모두)?풀어(?:줘|주세요)$/u.test(part) ||
    (target && part.startsWith(target) && /^(?:은|는|이|가)?(?:얼마인가요|얼마예요|뭐예요)$/u.test(part.slice(target.length))) ||
    (checked?.type === 'definite-integral' && /^(?:정)?적분값(?:을알려(?:줘|주세요)|[은이]얼마인가요)$/u.test(part)));
}

function polynomialInstructions(checked, titleInstruction, revealAnswer) {
  return [
    '학생의 마지막 질문에 맞는 풀이 단계를 고른다. 서버가 원문에서 식을 읽고 정확한 분수로 검산해 답을 작성한다. reply는 빈 문자열, plan은 null, step과 hintLevel은 0이다.',
    '처음부터 또는 첫 힌트를 요청하면 calculation.kind는 start다. 해 후보나 적분값이 맞는지 묻거나 다음 계산을 요청하면 candidate다. 전체 해설이나 모든 해, 최종 계산값을 알려 달라고 명시하면 complete다.',
    '학생이 확인할 수치를 보냈다면 candidate로 분류한다. 원문의 식 자체를 바꾸거나 무관한 질문이면 status는 clarify, calculation은 null이다.',
    'start와 candidate는 status guide이며 calculation.root와 calculation.value는 null이다.',
    revealAnswer ? '학생이 정답이나 전체 해설을 요청했다. complete에서 status는 complete, calculation.root는 null, calculation.value는 다음 문자열이다. ' +
      JSON.stringify(checked.answer) : '이번 답변에서는 complete를 선택하지 않는다.',
    titleInstruction
  ];
}

export function tutorRequest(input, previous, firstTurn, checked, revealAnswer) {
  const messages = input.input;
  const history = previous ? [
    ...messages.slice(0, -1),
    {role: 'assistant', content: stateLabel + '\n' + JSON.stringify(previous)},
    messages.at(-1)
  ] : messages;
  const titleInstruction = firstTurn ? 'title은 문항 출처 또는 핵심 개념의 한국어 제목 한 줄이며 28자 이내다.' : 'title은 빈 문자열로 보낸다.';
  return {
    ...input,
    input: history,
    text: {format},
    instructions: (checked && checked.type !== 'cubic-conditions' ? polynomialInstructions(checked, titleInstruction, revealAnswer) : checked ? [
      '학생의 마지막 말을 읽고 지금 확인할 풀이 내용을 calculation.kind로 고른다. 서버가 원문 조건을 직접 계산해 답을 쓰므로 reply는 빈 문자열, plan은 null, step과 hintLevel은 0으로 둔다. 이름이나 기호가 다르더라도 대화에서 어떤 대상을 뜻하는지 확인한다.',
      'start는 처음부터 모르겠다는 요청, distance는 두 실근 사이 거리 질문, equal-values는 조건 (나)의 의미 또는 두 함수값이 작은 근과 같은 이유를 묻는 질문이다. “(나)에 그런 말이 안 보인다”, “거리가 2라고 안 써 있다”처럼 원문에서 결론이 어떻게 나오는지 되묻는 말도 equal-values다.',
      'integral은 두 함수값이 둘 다 작은 근(α)이라고 확인하거나 적분식 세우기를 묻는 경우다. “둘 다 α”라고 하면 두 함수값을 뜻하는지 직전 답변에서 확인한다. candidate는 적분 방정식을 풀거나 후보를 조건에 대입하는 단계, complete는 전체 해설 또는 최종값 요청이다.',
      '학생이 원문의 수치나 식을 다른 것으로 명시해 정정하거나 이 문항과 무관한 질문을 하면 status는 clarify이고 calculation은 null이다. 원문에 어떤 결론이 직접 쓰여 있지 않다고 지적하는 것은 정정이 아니다.',
      '제출한 값이 맞는지 묻는 요청은 candidate다. 풀이 안내 단계에서는 status가 guide다. distance의 value는 문자열 ' + checked.width + '이다. 그 외의 안내 단계에서 root와 value는 null이다.',
      revealAnswer ? 'complete의 status는 complete다. 작은 근 root=' + checked.solution.root + '와 문제에서 묻는 함숫값 value=' +
        checked.solution.value + '을 문자열로 보낸다.' : '이번 답변에서는 complete를 선택하지 않는다.',
      titleInstruction
    ] : [
      input.instructions,
      'status는 핵심 문제 정보가 부족하면 clarify, 문제는 충분하지만 막힌 위치를 모르면 diagnose, 특정 단계를 안내할 수 있으면 guide, 답과 근거를 확인했거나 학생에게 요청받은 전체 해설을 제공했으면 complete다.',
      '계획의 problem에는 확인된 문제 조건, 수식과 구할 값을 3000자 이내로 담는다. 사용자가 문제를 정정한 내용도 반영한다. 학생의 질문과 학습 진행 상태는 problem에 섞지 않는다.',
      '계획의 method는 풀이 이름(80자 이내), reason은 이 문제의 어떤 조건 덕분에 그 방법이 유리한지 설명하는 문장(240자 이내)이다.',
      '계획의 alternative에는 실제로 쓸 수 있는 다른 방법의 이름(method, 80자 이내)과, 그 방법에서는 어떤 계산이나 경우 분기가 더 필요한지(tradeoff, 240자 이내)를 담는다. 예를 들어 곡선 사이 넓이에서 세로 띠와 가로 띠가 모두 가능하면 둘 중 하나를 추천하고 alternative에서 나머지를 구체적으로 비교한다. 비교할 만한 타당한 풀이가 없을 때만 null이다. 선택 이유와 비교에서 학생이 구해야 할 수치나 결론은 먼저 알려 주지 않는다.',
      '가로 띠 적분을 방법으로 제시할 때 method에 “가로 띠”라고 쓴다. 가로 띠의 경계를 설명할 때는 x를 y에 대한 식으로 푼다고 말한다. reason과 tradeoff에는 이 문제에서 경계가 달라지는 조건이나 계산량을 설명한다. 두 변수를 서로 바꾼다는 표현이나 맞바꿈 기호는 쓰지 않는다.',
      'steps는 완료한 단계까지 포함한 전체 풀이(1~8개)다. 각 단계의 title은 60자, goal과 check는 각각 200자, action은 240자 이내다.',
      '정적분으로 넓이나 부피를 구하는 계획에서는 적분식 세우기와 적분값 계산을 서로 다른 단계로 둔다. 학생이 위아래 함수만 판별했다면 다음 안내는 적분식 세우기다.',
      'clarify에서는 plan을 null로, step과 hintLevel을 0으로 둔다. 계획이 처음 생기거나 문제 정정 또는 유효한 접근 변경이 있을 때 plan을 채운다. 이미 저장된 계획을 이어가는 경우 plan은 null로 보내고 저장된 단계 번호를 사용한다.',
      'diagnose의 step과 hintLevel은 0이다. guide의 step은 1부터 시작하는 현재 단계 번호다. hintLevel은 조건과 개념을 연결하는 힌트 1, 식이나 계산 일부 2, 현재 단계 계산 설명 3이다. 같은 단계에서 학생이 다시 막히면 직전 힌트보다 구체적으로 돕는다. complete는 마지막 단계 번호와 hintLevel 0을 쓴다.',
      '저장된 상태가 guide이고 학생이 진행한 풀이 없이 “그래도 모르겠어요”처럼 힌트를 더 요청하면 plan은 null로 두고 직전 step을 그대로 유지한다. hintLevel은 최대 3까지 한 단계 높인다. 2에서는 직전 힌트의 첫 대입이나 계산을 실제로 보여 준 뒤 학생이 이어서 할 부분 하나를 남긴다. 3에서는 현재 단계의 계산을 설명한다.',
      '“그런가요? 잘 모르겠어요”처럼 학생이 이해하지 못했다고 하면 직전과 같은 설명을 표현만 바꿔 반복하지 않는다. 그 설명에서 빠진 연결 하나를 더 작은 예나 한 줄의 대입으로 보여 준다. 막힌 지점을 특정하기 어렵거나 이미 자세히 설명했다면, 방금 단계의 구체적인 두 지점 중 어디에서 막혔는지 질문 하나로 확인한다.',
      'reply는 800자 이내를 목표로 한다. 단계 번호, 단계명, 단계 목록과 풀이 방향 제목은 내부 계획에만 둔다. 학생에게는 제목 없이 설명을 바로 시작한다. 풀이 선택 이유나 다른 풀이가 질문에 도움이 되면 자연스러운 문장으로 설명한다. guide에서는 제안한 행동이 지금 목표에 맞는 수학적 근거를 한 문장 짚고, 질문은 필요할 때 한 개만 쓴다.',
      'hintLevel이 1이면 학생이 직접 할 행동 하나를 제시하고 그 행동의 계산 결과가 나오기 전에 답변을 끝낸다. 예를 들어 두 그래프 중 위쪽을 어떻게 판별하는지 묻는다면 교점 사이의 한 점에서 함수값을 비교해 보라고 안내한다. 대입 결과를 계산하거나 어느 그래프가 위인지 말하지 않는다.',
      '학생이 적분식을 아직 쓰지 않았다면, 이미 정한 구간과 “위 함수에서 아래 함수 빼기” 같은 틀을 주고 학생에게 식을 써 보라고 한다. 첫 힌트에서는 구체적인 함수까지 대입한 완성된 적분식을 보여 주거나 원시함수 계산을 요청하지 않는다. 기존 대화의 계획에 적분식 세우기와 계산이 한 단계로 묶여 있어도 같은 방식으로 안내한다.',
      '원래 문제의 조건 전체가 모순이거나 해가 없다고 답하려면 calculation.kind는 contradiction이고 root와 value는 null이다. 귀류법에서 잠시 세운 가정에 대한 모순은 이에 해당하지 않는다.',
      '원문을 직접 검산할 수 있는 문항 유형이 확인되지 않으면 정답을 확정하지 않고, 개념이나 다음 계산 방법을 안내한다. calculation은 null로 둔다.',
      titleInstruction,
      '대화에 있는 ' + stateLabel + '는 이미 확인된 문제 조건과 이전 단계, 힌트 수준을 담고 있다. 오래된 사진 인식 원문과 다르면 저장된 정정 내용을 사용하고, 학생이 이번에 조건을 정정하면 이 계획도 갱신한다.'
    ]).join('\n')
  };
}

function legacyMethodExplanation(method, details) {
  const horizontal = /(?:가로|수평)\s*띠/u.test(method);
  if (horizontal && !details.includes('x를 y에 대한 식으로 풀')) {
    return 'x를 y에 대한 식으로 풀어 가로 띠의 왼쪽과 오른쪽 경계를 정해요. ' + details;
  }
  return details;
}

function packTurn(reply, state, title = '') {
  if (!validState(state) || !validText(reply, 2400) || typeof title !== 'string') throw new Error('Invalid deep study response');
  const answer = studentReply(reply, state.plan);
  if (!answer) throw new Error('Empty deep study reply');
  const stored = storedPrefix + JSON.stringify({answer, state});
  if (Array.from(stored).length > 12000) throw new Error('Deep study response too long');
  return {stored, title: Array.from(title.trim().split(/\r?\n/)[0]).slice(0, 28).join('')};
}

const retryHint = '구한 값을 원래 조건에 대입해서 다시 확인해 보세요. 마지막으로 만든 식을 보내 주면 함께 살펴볼게요.';

export function localStudyFeedback(context, previous, reveal) {
  const {source, latest, checked, followup, changed} = context;
  const initial = {status: 'clarify', plan: null, step: 0, hintLevel: 0, problemSource: source};
  if (changed || previous?.revised) initial.revised = changed ? 1 : Math.min(7, previous.revised + 1);
  if (!source) return packTurn('수정한 조건을 기준으로 다시 확인할게요. 바뀐 식과 구하려는 값이 포함된 문제 전체를 적어 주세요.', initial);
  if (changed && checked) {
    const start = checkedGuidance(checked, null, {kind: 'start', value: null, root: null}, false);
    const {reply, ...state} = start;
    return packTurn('수정한 문제로 확인할게요. ' + reply, {...state, problemSource: true, revised: 1});
  }
  if (checked || reveal || changed) return null;
  // For unverified attempts the public feedback is entirely server-authored.
  // Only an actual request for instruction goes through to the open-ended tutor.
  const teachingQuestion = /(?:모르겠(?:어요|습니다)|힌트(?:를?\s*(?:주세요|줘))?|어떻게\s*[^.!?]{0,24}(?:나요|까요|죠|해요)|(?:뭘|무엇을|왜)\s*[^.!?]{0,30}(?:나요|까요|죠)|(?:개념|방법)(?:을|만)?\s*설명해\s*(?:주세요|줘))[.!?]?$/u.test(latest);
  const assessment = /맞(?:나요|는지|아요|죠|을까)|틀렸|틀린|오답|정답|제\s*답|인가요|인\s*것\s*같|나왔|검산|확인해/u.test(latest);
  const containsWork = /[\d=√±]|\\(?:frac|sqrt)|나와(?:요|서)|구했|얻었|답했/u.test(latest);
  if (!containsWork && studyHelpRequested(latest)) return null;
  if (!assessment && (!followup || teachingQuestion && !containsWork)) return null;
  const state = previous && !changed ? {...previous} : initial;
  if (initial.revised) state.revised = initial.revised;
  state.problemSource = state.plan?.problem === source ? true : source;
  const hint = /넓이/u.test(source) && /곡선|그래프|둘러싸/u.test(source) ?
    '두 그래프의 교점 사이에서 같은 입력값을 넣어 어느 쪽이 위인지 확인해 보세요. 위 함수에서 아래 함수를 빼는 순서로 적분식을 써 보세요.' : retryHint;
  return packTurn(hint, state);
}

const comparableReply = text => text.trim().replace(/[.!?。！？]+$/u, '').replace(/\s+/gu, ' ');

export function tutorResponse(raw, previous, checked, revealAnswer = false, context) {
  const result = JSON.parse(raw, cleanTutorStrings);
  const {title} = result;
  let {status, step, hintLevel, reply, calculation} = result;
  let plan = status === 'clarify' ? null : result.plan ?? previous?.plan;
  let expected;
  const verified = checked && checkedGuidance(checked, previous, calculation, revealAnswer, context?.previousReply);
  if (verified) {
    ({reply, plan, status, step, hintLevel, expected} = verified);
  } else if (calculation?.kind === 'contradiction' || contradictionClaim.test(reply)) {
    return null;
  } else if (status === 'complete' || calculation || (checked && status !== 'clarify')) {
    return null;
  } else if (checked) {
    reply = '어느 조건을 확인하고 싶은지 알려 주세요. 원문을 정정하는 경우에는 바뀐 조건을 포함한 문제 전체를 보내 주세요.';
  } else if (!revealAnswer && (finalAnswerLabel.test(reply) || /^(?:아니[요오]|틀렸|오답)/u.test(reply.trim()))) {
    reply = retryHint;
  }
  if (!checked && context?.previousReply && !context.changed && studyHelpRequested(context.latest) &&
      comparableReply(studentReply(reply, plan)) === comparableReply(context.previousReply)) {
    const question = '방금 풀이에서 식을 세우는 이유와 식을 세운 뒤 계산하는 방법 중 어느 쪽에서 막혔나요?';
    reply = context.previousReply === question ? askWhereStuck : question;
    if (previous) ({status, plan, step, hintLevel} = previous);
  }
  const state = {status, plan, step, hintLevel};
  if (context) state.problemSource = context.source === plan?.problem ? true : context.source;
  if (context?.changed || previous?.revised) state.revised = context?.changed ? 1 : Math.min(7, previous.revised + 1);
  if (checked) state.expected = expected ?? null;
  return packTurn(reply, state, title);
}
