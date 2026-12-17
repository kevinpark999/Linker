import katex from 'katex';
import browserMath from '../output/math-text.js';

export class TutorMathFormatError extends Error {}

const inline = body => '\\(' + body + '\\)';
const display = body => '\\[' + body + '\\]';

// A stray ESC before a bracket can turn [1] or the [t in [t,t+2] into
// a syntactically valid terminal command. Recover math before removing controls.
export function cleanTutorText(text, strict = false) {
  const recovered = text.replace(/(?:\u001b\[|\u009b)(\/?(?:math|latex)\])/gi, '[$1')
    .replace(/(?:\u001b\[|\u009b)([^[\]\r\n\u001b\u009b가-힣]+)\]/gu, (match, body) => {
      if (/^[?0-9;:]+m/u.test(body)) return match;
      return inline(body.includes(',') ? '[' + body + ']' : body);
    })
    .replace(/(?:\u001b\[|\u009b)[?0-9;:]*m/gu, '')
    .replaceAll('[?m', '');
  if (strict && /(?:\u001b\[|\u009b)/u.test(recovered)) {
    throw new TutorMathFormatError('제어 문자와 수식이 섞여 있어 원래 수식 확인 필요');
  }
  return recovered
    .replace(/(?:\u001B\[|\u009B)[0-?]*[ -/]*[@-~]/gu, '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/gu, '');
}

// Outside a recognized span these indicate markup that the browser would print literally.
const orphanMarkup = /\\(?:[()[\]]|[a-zA-Z]+)|\[\/?(?:math|latex)\]|(?<![a-z])ath\]|\$\$|(?<!\\)\$(?!\d+(?:[,.]\d+)*(?=\s|원|달러|$|[.!?,](?:\s|$)))|```(?:math|latex|tex)\b/iu;

export function normalizeTutorMath(text) {
  // JSON can decode an under-escaped TeX command as a control character. Dropping
  // it would turn e.g. a fraction into the valid, but different, expression "rac".
  if (/[\b\f][a-zA-Z]|\t(?:heta|imes|ext|frac|an)\b|\r(?:ight|angle)\b|\n(?:eq|abla|u)\b/u.test(text)) {
    throw new TutorMathFormatError('수식 명령의 역슬래시가 손상됨');
  }
  const recovered = cleanTutorText(text, true);
  if (/(?:후보|근|값|구간)(?:이|가|은|는)?\s+[,，]|(?:정한|구한|선택한|앞의)\s+(?:을|를)\s/u.test(recovered)) {
    throw new TutorMathFormatError('문장에서 수치나 기호가 누락됨');
  }
  const marked = recovered
    .replace(/\[(math|latex)\]((?:(?!\[\/?(?:math|latex)\])[\s\S])+?)\[\/\1\]/giu,
      (_, tag, body) => body.includes('\n') ? display(body) : inline(body))
    .replace(/(?<![a-zA-Z])ath\]((?:(?!ath\])[^\n가-힣])+?)ath\]/gu, (_, body) => inline(body))
    .replace(/```(?:math|latex|tex)[ \t]*\r?\n([\s\S]+?)\r?\n```/giu, (_, body) => display(body))
    .replace(/`([^`\n]+)`/gu, (original, body) => {
      if (/^(?:\\\(|\\\[|\$)/u.test(body)) return body;
      // A code span gives an explicit boundary for bare TeX or a simple expression.
      if (/\\[a-zA-Z]+|[α-ωΑ-Ω]/u.test(body) || /^[a-zA-Z0-9()[\],\s=+*/^<>\u2212-]+$/u.test(body) &&
          /[=+*/^<>]|[a-zA-Z]\(/u.test(body)) return inline(body);
      return original;
    });
  let result = '';
  for (const part of browserMath.mathParts(marked)) {
    if (part.formula === undefined) {
      if (!part.url && orphanMarkup.test(part.text)) throw new TutorMathFormatError('수식 구분자가 없거나 짝이 맞지 않음');
      result += part.text;
      continue;
    }
    const {formula, displayMode} = part;
    // Markdown is split into paragraphs and emphasis before the browser renders math.
    if (!formula || /\\[()[\]]|(?<!\\)\$|\[\/?math\]|ath\]|\n\s*\n|\*\*|^---$/imu.test(formula)) {
      throw new TutorMathFormatError('수식 안의 구분자가 충돌함');
    }
    try {
      katex.renderToString(formula, browserMath.mathOptions(displayMode));
    } catch {
      throw new TutorMathFormatError('KaTeX로 표시할 수 없는 수식');
    }
    result += displayMode ? display(formula) : inline(formula);
  }
  return result;
}
