import assert from 'node:assert/strict';
import test from 'node:test';
import {checkedStudyProblem} from '../server/study-math.mjs';
import {verifiedPolynomialSolution} from '../server/study-polynomial.mjs';
import {verifySubmittedValues} from '../server/study-guidance.mjs';

const check = (problem, target, value) => verifySubmittedValues(problem, value, {target, values: [value]});

test('the printed discriminant uses the same coefficients as the submitted-value check', () => {
  for (const source of ['x²/2+1=0', '0.5x²+1=0', '\\frac{1}{2}x^2+1=0']) {
    const problem = checkedStudyProblem(source);
    assert.match(verifiedPolynomialSolution(problem), /판별식이 \\\(-2\\\)/u);
    assert.equal(check(problem, 'discriminant', '-2').outcome, 'correct');
    assert.equal(check(problem, 'discriminant', '-8'), null);
    assert.equal(check(problem, 'discriminant', '8').outcome, 'incorrect');
  }
  const scaled = checkedStudyProblem('2x²-2x-4=0');
  assert.equal(check(scaled, 'discriminant', '36').outcome, 'correct');
  assert.equal(check(scaled, 'discriminant', '9'), null);
  assert.equal(check(scaled, 'discriminant', '18').outcome, 'incorrect');
});

test('integral bounds remain separate from coefficients before whitespace is removed', () => {
  for (const source of ['∫_0^10 x dx', '∫_{0}^{10}x dx', '∫₀¹⁰ x dx', '\\int_0^{10}x\\,dx']) {
    const problem = checkedStudyProblem(source);
    assert.equal(problem.answer, '50', source);
    assert.equal(check(problem, 'upper-bound', '10').outcome, 'correct');
    assert.equal(check(problem, 'final', '50').outcome, 'correct');
  }
  assert.equal(checkedStudyProblem('∫_0^1 2x dx').answer, '1');
  assert.equal(checkedStudyProblem('\\int_0^1 2x\\,dx').answer, '1');
  assert.equal(checkedStudyProblem('∫_0^-10 x dx').answer, '50');
  assert.equal(checkedStudyProblem('∫_0^12x dx'), null);
  assert.equal(checkedStudyProblem('\\int_0^10 x dx'), null);
});

test('a correct candidate is distinguished from finding all the real roots', () => {
  const problem = checkedStudyProblem('x²=4');
  assert.equal(check(problem, 'equation-root', '2').allRootsFound, false);
  assert.equal(check(problem, 'equation-root', '±2').allRootsFound, true);
  assert.equal(check(problem, 'equation-root', '\\pm 2').allRootsFound, true);
  assert.equal(check(problem, 'equation-root', '±3').outcome, 'incorrect');
  assert.equal(check(checkedStudyProblem('x²=2'), 'equation-root', '±√2').allRootsFound, true);
  assert.equal(check(checkedStudyProblem('x²=2'), 'equation-root', '√2').allRootsFound, false);
  assert.equal(verifySubmittedValues(problem, '2, 2', {target: 'equation-root', values: ['2','2']}).allRootsFound, false);
});
