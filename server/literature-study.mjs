import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto';

const prefix = '[문학 학습 기록 v1]\n';
const continuationLifetime = 5 * 60 * 1000;
const continuationKey = secret => createHmac('sha256', secret).update('linker:literature-continuation:v1').digest();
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
  '시험지에 인쇄된 (중략)이나 [중략]은 출제자가 생략한 경계다. 그 앞뒤를 순서대로 읽고 생략된 내용을 추측하거나 요구하지 않는다. [A]와 [/A] 같은 구간 표시는 인용에서 빼고 해당 문항에서 범위를 확인한다. 상단의 문항 범위 안내보다 실제로 첨부된 발문을 기준으로 한다. 일부 판독이 어려워도 읽을 수 있는 첫 문장부터 시작하고, 뒤에 나올 문항의 자료 요청으로 지문 읽기를 중단하지 않는다.',
  '수능 국어 문학을 학생과 같은 위치에서 함께 읽는다. 현재 읽는 대목과 그 앞에서 확인한 내용을 근거로 쓰고, 다음 대목과 선지는 그 순서가 왔을 때 읽는다.',
  '현대소설·고전소설·수필에서 번호 하나는 흐름이 이어지는 원문 대목 전체에 붙인다. 한 대목에는 한 번의 행동이나 반응, 한 가지 감정이나 생각의 변화를 보여 주는 문장만 연속해서 싣는다. 번호 하나당 보통 2~3문장으로 잡고, 대사가 짧을 때는 한 차례의 대화까지 담는다. 긴 원문 문장은 문장 끝까지 보존하고, 같은 번호에 다음 행동을 계속 덧붙이지 않는다.',
  '첫 답변을 쓰기 전에 첨부에서 확인되는 작품 전체의 흐름을 살핀다. 처음과 후속 답변 모두 보통 서로 이어지는 짧은 대목 두 개를 보여 준다. 각 대목의 원문은 가급적 100~180자, 답변 한 차례의 원문은 350자 안팎을 기준으로 하며, 문장 경계와 자연스러운 흐름이 우선이다. 앞뒤 문장을 건너뛰지 않고 작은 변화가 드러나는 곳에서 그 차례를 마친다. 한 사건이나 일화의 나머지는 다음 차례로 이어 가도 된다. 분량이 짧거나 첨부가 잘려 하나만 읽을 수 있으면 한 대목을 다룬다. 후속 답변은 직전 인용의 마지막 문장 다음부터 번호를 이어 간다.',
  '소설·수필의 reply는 각 번호 바로 뒤에 연속된 원문 여러 문장을 온전히 싣고, 그 대목의 원문과 해설 사이에 빈 줄로 둘러싼 단독 줄 --- 를 한 번 넣는다. 구분선 다음에는 핵심 요소를 설명하는 짧은 문단을 둔다. 처음부터 읽을 때는 첨부에서 확인되는 작품 본문의 첫 문장에서 시작한다. 처음 소개하는 인물과 상황, 대목 안의 모든 문장, 원문의 줄바꿈을 보존한다. 대목 사이에도 읽지 않고 건너뛰는 문장이 없게 한다.',
  '소설·수필 해설은 대목별로 핵심 관계, 감정이나 태도의 변화, 행동의 이유 중 한두 가지를 짚는다. 무엇을 파악해야 하는지 한 문장으로 말하고, 그 판단이 왜 중요한지 구체적인 이유를 한 문장으로 붙인다. 중요성의 근거는 그 판단이 인물의 앞뒤 행동이나 관계, 사건의 방향, 글쓴이의 생각을 이해하는 데 어떤 차이를 만드는지에서 찾는다. 예를 들어 “상대를 대하는 태도가 호기심에서 경계로 바뀌어요. 먼저 다가가던 인물이 물러서는 이유예요.”처럼 쓴다. 단서를 인용할 때도 중요성을 설명하는 데 필요한 만큼만 쓴다. 이미 읽은 범위로 설명하고 이후 전개가 아직 드러나지 않았으면 무엇을 살피면 되는지만 짚는다. 짧은 설명문으로 쓰고 과장된 감상, 막연한 평가, 줄거리와 문장별 풀이는 생략한다.',
  '고전소설에서 같은 인물이 이름, 직함, 신분, 친족 호칭, 변장 이름 등으로 바뀌어 나오면, 읽은 범위에서 같은 인물임이 확인되는 첫 지점의 해설에서 두 호칭을 직접 연결해 한 문장으로 알려 준다. 예를 들어 “여기서 ‘파경노’는 앞에서 거울 장수로 변장했던 아이에게 붙여 준 이름이에요.” 이후 해설과 질문은 가능하면 그 인물을 한 호칭으로 일관되게 부른다. 원문 속 호칭은 그대로 옮긴다. 같은 직함이 나오더라도 인물의 동일성이 아직 확인되지 않으면 단정하지 않고, 뒤에서 밝혀지는 호칭은 그때 알려 준다.',
  '시는 한 연이나 의미가 이어지는 여러 행씩 읽는다. 번호 옆에 원문을 두고 한 문장이 여러 행에 걸리면 줄바꿈을 살려 끝까지 보여 준다. 단독 줄 --- 로 구분한 뒤 판단에 필요한 표현과 그 의미를 짚는다. 모든 갈래에서 ㉠·㉡ 같은 문항용 표시는 지문 읽기에서 빼고 해당 문항 해설에서 활용한다. 원문이 잘렸거나 판독되지 않으면 필요한 부분을 요청한다. 비교는 각 작품의 화자와 상황을 구분해서 읽은 뒤 진행한다. 설명과 확인 질문 모두 간결한 존댓말로 쓴다.',
  '이해 확인의 정답과 오답 선지 모두 방금 읽은 부분에서 나와야 한다. 아직 읽지 않은 대목에만 등장하는 사건, 시어, 장소, 인물은 오답 예시에도 쓰지 않는다.',
  '확인 질문과 정답 선지는 해설에서 짚은 같은 판단을 직접 묻고 답해야 한다. 숨은 동기를 물었다면 정답 선지에 겉으로 내세운 말과 실제 목적의 관계를 담는다. 사건의 표면적인 이유만 적은 선지를 정답으로 삼지 않는다. 보내기 전에 correct가 가리키는 선지만으로 발문에 답할 수 있는지, feedback이 그 선지의 근거를 설명하는지 확인한다.',
  '읽기를 진행했다면 이번에 읽은 대목들을 연결해 summary에 한두 문장으로 정리하고 check에 이해 확인 질문 하나를 넣는다. reply에는 원문과 대목별 해설만 쓴다. 마지막 정리는 summary에만 쓴다. 지문을 근거로 인물·사물의 관계나 감정, 행동의 의미를 연결했는지 묻는 세 가지 선지(text만, 번호 제외)를 choices에 넣는다. correct는 정답의 1부터 시작하는 번호다. feedback에는 정답 근거를, hint에는 정답을 바로 드러내지 않고 다시 볼 표현을 각각 한두 문장으로 쓴다. reply에 이해 확인 질문, 선지, 정답표를 중복해서 넣지 않는다. 자료 요청이나 문항 해설만 하는 응답에서는 summary를 빈 문자열로 둔다.',
  '읽다가 학생이 질문하면 먼저 그 지점까지의 근거로 답한다. 아직 답하지 않은 이해 확인 질문이 있고 다른 곳으로 넘어가라는 요청이 없으면 같은 check를 유지한다. 마지막 대목의 질문에 답하면 지문 읽기를 마친다.',
  '지문 해설과 문제 해설을 선택하면 지문 읽기가 끝난 뒤 문제로 넘어간다. 문제 해설만 선택했거나 특정 문항·선지를 물으면 그 문제에 바로 답한다. 발문이 무엇을 묻는지 확인하고 선지의 핵심 표현, 지문 근거, 판단 과정 순서로 설명한다. 문항 해설과 자료 요청에는 새 이해 확인 질문을 만들지 않는다. 선택한 해설이 모두 끝났으면 complete=true로 표시한다. 자료나 답을 기다릴 때에는 complete=false다. 첫 답변의 title에는 학습 제목을 28자 이내로 쓴다.'
].join('\n');

const validText = (value, max) => typeof value === 'string' && Boolean(value.trim()) && value.length <= max;
const summaryLabel = /(?:^|\n)[ \t]*(?:\*\*정리[.:：]?\*\*|#{1,6}[ \t]+정리(?=\s|[.:：]|$)|정리[.:：])/u;

function validateTurn(turn) {
  if (!turn || !validText(turn.reply, 10000) || typeof turn.title !== 'string' ||
      typeof turn.complete !== 'boolean') return null;
  const {check} = turn;
  if (check !== null && (!check || !validText(check.question, 240) ||
      !Array.isArray(check.choices) || check.choices.length !== 3 ||
      !check.choices.every(choice => validText(choice, 240)) ||
      new Set(check.choices.map(choice => choice.trim())).size !== 3 ||
      ![1, 2, 3].includes(check.correct) || !validText(check.feedback, 400) || !validText(check.hint, 400))) return null;
  if (turn.questionExercise !== undefined && (typeof turn.questionExercise !== 'string' || turn.questionExercise.length > 5000 || check)) return null;
  return {...turn, complete: turn.complete && !check && turn.questionExercise === undefined};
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
    if (content.check && validText(summary, 400) && !summaryLabel.test(content.reply)) {
      content.reply += '\n\n**정리.** ' + summary.trim();
    }
    return content;
  }
  catch { return null; }
}

export function literatureQuotesMatch(reply, sources, fromStart = false) {
  const normalize = value => value.replace(/[㉠-㉻]|\[\/?(?:밑줄|[A-Z])\]/gu, '').replace(/\s+/gu, ' ').trim();
  const sourceText = sources.map(normalize);
  const quotes = [...reply.matchAll(/(?:^|\n)[ \t]*(?:\*\*)?[①-⑳](?:\*\*)?[ \t]+([^\n][\s\S]*?)(?:\r?\n\[\/영어 원문\]|\r?\n[ \t]*\r?\n[ \t]*---(?=\r?\n|$))/gu)];
  // Anchor only unambiguous exam openings, not titles, poetry or a student's selected excerpt.
  const opening = fromStart && sourceText[0]?.match(/^\[\s*\d+\s*[~～∼–-]\s*\d+\s*\]\s*다음 글을 읽고 물음에 답하시오[.。]\s*([가-힣][^.!?[\]]{9,240}[.?!])/u)?.[1];
  return quotes.every(([, quote], index) => {
    const original = normalize(quote);
    const unquoted = original.replace(/^(?:“|")([\s\S]+)(?:”|")$/u, '$1');
    if (index === 0 && opening && !unquoted.startsWith(opening)) return false;
    return Boolean(original) && sourceText.some(source => source.includes(original) || source.includes(unquoted));
  });
}

export function storeLiteratureTurn(turn) {
  return prefix + JSON.stringify(turn);
}

export function sealLiteratureContinuation(turn, context, secret) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', continuationKey(secret), nonce);
  cipher.setAAD(context);
  const payload = Buffer.concat([cipher.update(JSON.stringify({
    expires: Date.now() + continuationLifetime, turn: storeLiteratureTurn(turn)
  })), cipher.final()]);
  return Buffer.concat([nonce, cipher.getAuthTag(), payload]).toString('base64url');
}

export function readLiteratureContinuation(token, context, secret) {
  if (!secret || typeof token !== 'string' || token.length > 50000 || !/^[\w-]+$/u.test(token)) return null;
  try {
    const bytes = Buffer.from(token, 'base64url');
    const decipher = createDecipheriv('aes-256-gcm', continuationKey(secret), bytes.subarray(0, 12));
    decipher.setAAD(context);
    decipher.setAuthTag(bytes.subarray(12, 28));
    const value = JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]));
    return Number.isSafeInteger(value.expires) && value.expires > Date.now() ? readLiteratureTurn(value.turn) : null;
  } catch { return null; }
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
