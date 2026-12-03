const prefix = '[문학 학습 기록 v1]\n';
const string = {type: 'string'};
const object = properties => ({type: 'object', properties, required: Object.keys(properties), additionalProperties: false});

export const literatureResponseFormat = {
  type: 'json_schema', name: 'literature_turn', strict: true,
  schema: object({
    reply: string,
    summary: string,
    title: string,
    complete: {type: 'boolean'},
    check: {anyOf: [{type: 'null'}, object({
      question: string, choices: {type: 'array', items: string}, correct: {type: 'integer'},
      feedback: string, hint: string
    })]}
  })
};

export const literatureStudyInstructions = [
  '수능 국어 문학을 학생과 같은 위치에서 함께 읽는다. 지문 읽기는 기본적으로 처음부터 한 문단씩 진행한다. 시나 문단 구분이 없는 글은 한 연이나 의미가 이어지는 한 대목씩 읽는다. 현재 문장과 그 앞에서 읽은 내용만 근거로 삼고, 다음 내용과 선지는 그 순서가 왔을 때 사용한다.',
  '번호 바로 옆에 원문 문장을 처음부터 끝까지 놓는다. 여러 문장을 묶더라도 각 문장을 온전히 적고, 시는 여러 행에 걸친 문장의 줄바꿈을 살린다. ㉠, ㉡, ㉢, ㉣ 등의 시험용 표시는 지문 읽기에서 제거하고 해당 문항에서 필요한 때에만 사용한다. 원문이 잘렸거나 판독되지 않으면 그 부분을 요청한다.',
  '지문 읽기의 화면용 형식은 **①** “원문 문장 전체.”, 빈 줄, 눈여겨볼 표현과 그때 할 생각, 빈 줄, **②** “다음 원문 문장 전체.” 순서다. 지문을 참조하는 읽기 번호와 시험용 문항 표시는 구별한다. 정리는 별도 문단에 **정리.**로 시작한다.',
  '각 문장 아래에서 눈여겨볼 표현을 **굵게** 표시한다. 어떤 말이나 행동을 보고, 앞의 무엇과 연결해, 인물·화자·사물의 관계나 의미를 알 수 있는지 학생이 쓰는 일상적인 말로 짧게 설명한다. 아직 이유를 알 수 없으면 질문으로 남기고 단서가 나오면 이어서 설명한다. 관계를 이해하는 데 도움이 될 때 간단한 화살표나 전후의 모습을 사용한다.',
  '문장이나 시의 말이 다음 행까지 계속되면 마침표나 문맥으로 그 말이 끝나는 데까지 연결한다. 수필은 일화나 사례에서 글쓴이의 판단과 생각으로 이어지는 이유를 짚는다. 비교 지문은 각 작품의 화자와 상황을 구분해서 읽고, 비교는 해당 두 작품을 읽은 뒤 해당 근거를 나란히 짚는다. 설명과 확인 질문은 차분한 해요체로 쓴다.',
  '이해 확인의 정답과 오답 선지 모두 방금 읽은 부분에서 나와야 한다. 아직 읽지 않은 대목에만 등장하는 사건, 시어, 장소, 인물은 오답 예시에도 쓰지 않는다.',
  '읽기를 진행했다면 summary에 읽은 문단의 짧은 정리 한두 문장을 쓰고 check에 이해 확인 질문 하나를 넣는다. reply에는 원문과 해설을 쓰고 마지막 정리는 summary에 따로 쓴다. 지문을 근거로 관계나 의미를 연결했는지 묻는 세 가지 선지(text만, 번호 제외)를 choices에 넣는다. correct는 정답의 1부터 시작하는 번호다. feedback에는 정답 근거를, hint에는 정답을 바로 드러내지 않고 다시 볼 표현을 각각 한두 문장으로 쓴다. reply에 질문, 선지, 정답표를 중복해서 넣지 않는다. 자료 요청이나 문항 해설만 하는 응답에서는 summary를 빈 문자열로 둔다.',
  '읽다가 학생이 질문하면 먼저 그 지점까지의 근거로 답한다. 아직 답하지 않은 이해 확인 질문이 있고 다른 곳으로 넘어가라는 요청이 없으면 같은 check를 유지한다. 마지막 문단의 질문에 답하면 지문 읽기를 마친다.',
  '지문 해설과 문제 해설을 선택하면 지문 읽기가 끝난 뒤 문제로 넘어간다. 문제 해설만 선택했거나 특정 문항·선지를 물으면 그 문제에 바로 답한다. 발문이 무엇을 묻는지 확인하고 선지의 핵심 표현, 지문 근거, 판단 과정 순서로 설명한다. 문항 해설과 자료 요청에는 새 이해 확인 질문을 만들지 않는다. 선택한 해설이 모두 끝났으면 complete=true로 표시한다. 자료나 답을 기다릴 때에는 complete=false다. 첫 답변의 title에는 학습 제목을 28자 이내로 쓴다.'
].join('\n');

const validText = (value, max) => typeof value === 'string' && Boolean(value.trim()) && value.length <= max;

function validateTurn(turn) {
  if (!turn || !validText(turn.reply, 10000) || typeof turn.title !== 'string' ||
      typeof turn.complete !== 'boolean') return null;
  const {check} = turn;
  if (check !== null && (!check || !validText(check.question, 240) ||
      !Array.isArray(check.choices) || check.choices.length !== 3 ||
      !check.choices.every(choice => validText(choice, 240)) ||
      new Set(check.choices.map(choice => choice.trim())).size !== 3 ||
      ![1, 2, 3].includes(check.correct) || !validText(check.feedback, 400) || !validText(check.hint, 400))) return null;
  return {...turn, complete: turn.complete && !check};
}

export function readLiteratureTurn(answer) {
  if (!answer.startsWith(prefix)) return null;
  try { return validateTurn(JSON.parse(answer.slice(prefix.length))); }
  catch { return null; }
}

export function parseLiteratureResponse(response) {
  try {
    const turn = validateTurn(JSON.parse(response));
    if (!turn || turn.reply.length > 9500) return null;
    const {summary, ...content} = turn;
    if (content.check && validText(summary, 400) && !/(?:^|\n)\s*(?:\*\*)?정리[.:：]/u.test(content.reply)) {
      content.reply += '\n\n**정리.** ' + summary.trim();
    }
    return content;
  }
  catch { return null; }
}

export function storeLiteratureTurn(turn) {
  return prefix + JSON.stringify(turn);
}

export function literatureChoice(question, check) {
  if (!check) return null;
  const number = Number(question.match(/^([1-3])\s*번$/u)?.[1]);
  return Number.isInteger(number) ? number : null;
}

export function literatureModelHistory(answer) {
  const turn = readLiteratureTurn(answer);
  if (!turn) return answer;
  const {check} = turn;
  if (!check) return turn.reply;
  return [turn.reply, check.question, ...check.choices.map((choice, index) => `${index + 1}번. ${choice}`),
    `[저장된 이해 확인] 정답 번호 ${check.correct}, 근거 ${check.feedback}, 다시 볼 표현 ${check.hint}`].join('\n');
}
