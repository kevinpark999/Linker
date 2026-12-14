import { readFileSync } from 'node:fs';

const names = [
  'english-study', 'toeic-style-english', 'literature-solving',
  'literature-quick-explanation', 'nonfiction-solving', 'nonfiction-quick-explanation'
];

const skills = new Map(names.map(name => {
  const file = new URL(`./study-skills/${name}/SKILL.md`, import.meta.url);
  const source = readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  const body = source.match(/^---\n[\s\S]*?\n---\n([\s\S]+)$/u)?.[1].trim();
  if (!body) throw new Error(`Missing study instructions in ${name}`);
  return [name, body];
}));

export function languageSkill(subject, genre, mode) {
  if (subject === '영어') {
    const english = skills.get('english-study');
    return genre === '문법·어휘'
      ? english + '\n\n토익식 문항일 때만 아래 문항 풀이 기준을 함께 적용한다.\n' + skills.get('toeic-style-english')
      : english;
  }
  if (subject !== '국어') return '';
  if (genre === '문학') return skills.get(mode === 'think' ? 'literature-solving' : 'literature-quick-explanation');
  if (genre === '비문학') return skills.get(mode === 'think' ? 'nonfiction-solving' : 'nonfiction-quick-explanation');
  return '';
}
