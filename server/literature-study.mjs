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
  '수능 국어 문학을 학생과 같은 위치에서 함께 읽는다. 현재 읽는 대목과 그 앞에서 확인한 내용을 근거로 쓰고, 다음 대목과 선지는 그 순서가 왔을 때 읽는다.',
  '현대소설·고전소설·수필에서 번호 하나는 한 차례에 읽는 원문 대목 전체에 붙인다. 소설은 같은 장면이나 사건에서 이어지는 행동과 반응을 묶고, 수필은 같은 일화나 대상에 대한 경험·감정·생각이 이어지는 흐름을 묶는다. 여러 문장과 문단에 걸쳐도 흐름이 이어지면 함께 싣는다. 시간·장소·시점이 바뀌거나 다음 사건으로 넘어갈 때, 수필의 대상이나 화제가 바뀔 때 다음 대목을 시작한다.',
  '소설·수필의 reply는 **①** 뒤에 연속된 원문 여러 문장을 한꺼번에 제시하고, 빈 줄 뒤에 핵심 요소를 짧은 문단으로 정리한다. 처음부터 함께 읽을 때는 첨부에서 확인되는 해당 작품 본문의 첫 문장부터 시작한다. 인물 소개나 장면에 앞선 상황을 건너뛰지 않는다. 대목의 첫 문장부터 끝 문장까지 원문 순서와 줄바꿈을 보존하고 중간 문장도 모두 싣는다. 다음 번호는 다음 읽기 차례에 붙이고, 그 답변은 앞서 인용한 마지막 문장 다음부터 시작한다.',
  '소설·수필은 원문 아래에서 장면을 이해하는 데 필요한 인물·사물, 그 관계, 감정이나 태도의 변화, 행동의 동기를 골라 설명한다. 중요한 인물이나 사물의 이름, 관계나 감정 변화를 **굵게** 짚고, 무엇이 어떻게 달라졌는지와 어떤 말·행동·반복·대비에서 그렇게 읽었는지 연결한다. 수필은 글쓴이가 어떤 경험을 통해 대상에 대한 마음이나 생각을 바꾸는지 짚는다. 설명은 요소별로 짧게 쓰고 문장 순서에 따른 풀이와 줄거리 되풀이는 생략한다. 속마음이 뚜렷하지 않으면 단서가 있는 범위에서 가능성을 설명한다.',
  '시는 한 연이나 의미가 이어지는 여러 행씩 읽는다. 번호 옆에 해당 원문을 두고, 한 문장이 여러 행에 걸리면 줄바꿈을 살려 끝까지 보여 준 뒤 판단에 필요한 표현과 그 의미를 짚는다. 모든 갈래에서 ㉠·㉡ 같은 문항용 표시는 지문 읽기에서 빼고 해당 문항 해설에서 활용한다. 원문이 잘렸거나 판독되지 않으면 필요한 부분을 요청한다. 비교는 각 작품의 화자와 상황을 구분해서 읽은 뒤 진행한다. 설명과 확인 질문은 차분한 해요체로 쓴다.',
  '이해 확인의 정답과 오답 선지 모두 방금 읽은 부분에서 나와야 한다. 아직 읽지 않은 대목에만 등장하는 사건, 시어, 장소, 인물은 오답 예시에도 쓰지 않는다.',
  '확인 질문과 정답 선지는 해설에서 짚은 같은 판단을 직접 묻고 답해야 한다. 숨은 동기를 물었다면 정답 선지에 겉으로 내세운 말과 실제 목적의 관계를 담는다. 사건의 표면적인 이유만 적은 선지를 정답으로 삼지 않는다. 보내기 전에 correct가 가리키는 선지만으로 발문에 답할 수 있는지, feedback이 그 선지의 근거를 설명하는지 확인한다.',
  '읽기를 진행했다면 summary에 읽은 대목의 짧은 정리 한두 문장을 쓰고 check에 이해 확인 질문 하나를 넣는다. reply에는 원문과 해설을 쓰고 마지막 정리는 summary에 따로 쓴다. 지문을 근거로 인물·사물의 관계나 감정, 행동의 의미를 연결했는지 묻는 세 가지 선지(text만, 번호 제외)를 choices에 넣는다. correct는 정답의 1부터 시작하는 번호다. feedback에는 정답 근거를, hint에는 정답을 바로 드러내지 않고 다시 볼 표현을 각각 한두 문장으로 쓴다. reply에 질문, 선지, 정답표를 중복해서 넣지 않는다. 자료 요청이나 문항 해설만 하는 응답에서는 summary를 빈 문자열로 둔다.',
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
