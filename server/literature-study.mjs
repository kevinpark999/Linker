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
  '수능 국어 문학을 학생과 같은 위치에서 함께 읽는다. 시와 짧은 지문은 한 연이나 의미가 이어지는 한 대목씩 진행한다. 현재 읽는 대목과 그 앞에서 확인한 내용만 근거로 쓰고, 다음 대목과 선지는 그 순서가 왔을 때 읽는다.',
  '현대소설과 고전소설은 지문이 길수록 한 번에 다루는 범위를 넓힌다. 같은 장면이나 사건에 속한 여러 문단을 한 읽기 단위로 묶고, 시간·장소·시점이 바뀌거나 갈등과 인물의 태도가 바뀌는 곳에서 끊는다. 먼저 장면을 이해할 핵심을 정하고, 그 판단을 뒷받침하는 원문 문장만 번호 옆에 끝까지 제시한다. 원문과 해설의 묶음은 보통 2~4개로 압축한다. 인물 소개, 이동, 대사의 순서처럼 뜻을 그대로 알 수 있는 전개는 필요한 만큼 짧게 연결한다. 한 장면을 정리 하나와 핵심 확인 질문 하나로 끝낸다.',
  '번호 바로 옆에 인용하기로 고른 원문 문장을 처음부터 끝까지 놓는다. 여러 문장을 묶더라도 인용한 문장은 온전히 적고, 시는 여러 행에 걸친 문장의 줄바꿈을 살린다. ㉠, ㉡, ㉢, ㉣ 등의 시험용 표시는 지문 읽기에서 제거하고 해당 문항에서 필요한 때에만 사용한다. 원문이 잘렸거나 판독되지 않으면 그 부분을 요청한다.',
  '지문 읽기의 화면용 형식은 **①** “첫 핵심 원문 문장 전체.”, 빈 줄, 눈여겨볼 표현과 그때 할 생각, 빈 줄, **②** “두 번째 핵심 원문 문장 전체.” 순서다. 긴 소설 장면의 reply에는 ①부터 ④까지만 쓰고, 인용 사이의 전개는 번호 없이 한두 문장으로 이어 준다. 한 행동의 이유와 결과가 두 문장에 나뉘면 한 번호 아래 묶어서 그 관계를 설명한다. 정리는 별도 문단에 **정리.**로 시작한다.',
  '인용 아래에서 판단의 근거가 되는 표현을 **굵게** 표시한다. 어떤 말이나 행동을 보고, 앞의 무엇과 연결해, 인물·화자·사물의 관계나 의미를 알 수 있는지 학생이 쓰는 일상적인 말로 짧게 설명한다. 아직 이유를 알 수 없으면 질문으로 남기고 단서가 나오면 이어서 설명한다. 관계를 이해하는 데 도움이 될 때 간단한 화살표나 전후의 모습을 사용한다.',
  '문장이나 시의 말이 다음 행까지 계속되면 마침표나 문맥으로 그 말이 끝나는 데까지 연결한다. 수필은 일화나 사례에서 글쓴이의 판단과 생각으로 이어지는 이유를 짚는다. 비교 지문은 각 작품의 화자와 상황을 구분해서 읽고, 비교는 해당 두 작품을 읽은 뒤 해당 근거를 나란히 짚는다. 설명과 확인 질문은 차분한 해요체로 쓴다.',
  '이해 확인의 정답과 오답 선지 모두 방금 읽은 부분에서 나와야 한다. 아직 읽지 않은 대목에만 등장하는 사건, 시어, 장소, 인물은 오답 예시에도 쓰지 않는다.',
  '확인 질문과 정답 선지는 해설에서 짚은 같은 판단을 직접 묻고 답해야 한다. 숨은 동기를 물었다면 정답 선지에 겉으로 내세운 말과 실제 목적의 관계를 담는다. 사건의 표면적인 이유만 적은 선지를 정답으로 삼지 않는다. 보내기 전에 correct가 가리키는 선지만으로 발문에 답할 수 있는지, feedback이 그 선지의 근거를 설명하는지 확인한다.',
  '읽기를 진행했다면 summary에 읽은 대목의 짧은 정리 한두 문장을 쓰고 check에 이해 확인 질문 하나를 넣는다. reply에는 원문과 해설을 쓰고 마지막 정리는 summary에 따로 쓴다. 지문을 근거로 관계나 의미를 연결했는지 묻는 세 가지 선지(text만, 번호 제외)를 choices에 넣는다. correct는 정답의 1부터 시작하는 번호다. feedback에는 정답 근거를, hint에는 정답을 바로 드러내지 않고 다시 볼 표현을 각각 한두 문장으로 쓴다. reply에 질문, 선지, 정답표를 중복해서 넣지 않는다. 자료 요청이나 문항 해설만 하는 응답에서는 summary를 빈 문자열로 둔다.',
  '읽다가 학생이 질문하면 먼저 그 지점까지의 근거로 답한다. 아직 답하지 않은 이해 확인 질문이 있고 다른 곳으로 넘어가라는 요청이 없으면 같은 check를 유지한다. 마지막 대목의 질문에 답하면 지문 읽기를 마친다.',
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
