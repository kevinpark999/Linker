const coefficientLimit = 10n ** 128n;

export function rational(numerator, denominator = 1n) {
  if (!denominator) throw new RangeError('Division by zero');
  if (numerator >= coefficientLimit || numerator <= -coefficientLimit ||
      denominator >= coefficientLimit || denominator <= -coefficientLimit) throw new RangeError('Coefficient size');
  if (denominator < 0n) return rational(-numerator, -denominator);
  let a = numerator < 0n ? -numerator : numerator;
  let b = denominator;
  while (b) [a, b] = [b, a % b];
  return {n: numerator / a, d: denominator / a};
}

export const zero = rational(0n);
export const one = rational(1n);
export const add = (a, b) => rational(a.n * b.d + b.n * a.d, a.d * b.d);
export const negate = ({n, d}) => ({n: -n, d});
export const multiply = (a, b) => rational(a.n * b.n, a.d * b.d);
export const divide = (a, b) => rational(a.n * b.d, a.d * b.n);
export const equal = (a, b) => a.n === b.n && a.d === b.d;
export const exactNumber = ({n, d}) => d === 1n ? String(n) : n + '/' + d;

export function readNumber(value) {
  if (typeof value !== 'string') return null;
  const match = value.trim().match(/^([+-]?)(\d{1,12})(?:\.(\d{1,8})|\/(\d{1,12}))?$/u);
  if (!match || (match[4] && !BigInt(match[4]))) return null;
  const [, sign, whole, decimal = '', denominator] = match;
  return rational(BigInt(sign + whole + decimal), denominator ? BigInt(denominator) : 10n ** BigInt(decimal.length));
}

export function texNumber({n, d}) {
  if (d === 1n) return String(n);
  return (n < 0n ? '-' : '') + '\\frac{' + (n < 0n ? -n : n) + '}{' + d + '}';
}

export function addPolynomials(left, right) {
  const terms = Array.from({length: Math.max(left.length, right.length)}, (_, index) =>
    add(left[index] ?? zero, right[index] ?? zero));
  while (terms.length > 1 && !terms.at(-1).n) terms.pop();
  return terms;
}

function multiplyPolynomials(left, right) {
  if (left.length + right.length > 14) throw new RangeError('Polynomial degree');
  const coefficients = Array.from({length: left.length + right.length - 1}, () => zero);
  left.forEach((a, i) => right.forEach((b, j) => {
    coefficients[i + j] = add(coefficients[i + j], multiply(a, b));
  }));
  return addPolynomials(coefficients, [zero]);
}

export function evaluatePolynomial(terms, point) {
  return terms.reduceRight((sum, term) => add(multiply(sum, point), term), zero);
}

export function texPolynomial(terms, variable = 'x') {
  const nonzero = terms.map(({n, d}, degree) => ({n, d, degree})).filter(({n}) => n).reverse();
  if (!nonzero.length) return '0';
  return nonzero.map(({n, d, degree}, index) => {
    const sign = n < 0n ? '-' : index ? '+' : '';
    const magnitude = rational(n < 0n ? -n : n, d);
    const coefficient = degree && equal(magnitude, one) ? '' : texNumber(magnitude);
    return sign + coefficient + (degree ? variable : '') + (degree > 1 ? '^{' + degree + '}' : '');
  }).join('');
}

// This grammar accepts polynomial expressions only. Division requires a constant denominator.
export function readPolynomial(source, variable = 'x') {
  if (source.length > 180) return null;
  const tokens = source.match(/\d+(?:\.\d+)?|[a-z]|[+\-*/^()]/gu) ?? [];
  if (!tokens.length || tokens.length > 64 || tokens.join('') !== source) return null;
  let position = 0;
  const peek = () => tokens[position];
  function primary() {
    const token = tokens[position++];
    if (token === variable) return [zero, one];
    if (token === '(') {
      const terms = expression();
      if (tokens[position++] !== ')') throw new SyntaxError('Missing closing parenthesis');
      return terms;
    }
    const constant = readNumber(token);
    if (!constant) throw new SyntaxError('Expected a constant or variable');
    return [constant];
  }
  function factor() {
    if (peek() === '+' || peek() === '-') {
      const negative = tokens[position++] === '-';
      const terms = factor();
      return negative ? terms.map(negate) : terms;
    }
    const base = primary();
    if (peek() !== '^') return base;
    position++;
    const exponent = tokens[position++];
    if (!/^(?:[0-9]|1[0-2])$/u.test(exponent)) throw new SyntaxError('Invalid polynomial exponent');
    let result = [one];
    for (let power = 0; power < Number(exponent); power++) result = multiplyPolynomials(result, base);
    return result;
  }
  function product() {
    let terms = factor();
    while (peek() === '*' || peek() === '/' || peek() === '(' || peek() === variable) {
      const operator = peek();
      if (operator === '/' || operator === '*') position++;
      const right = factor();
      if (operator === '/') {
        if (right.length !== 1) throw new SyntaxError('Nonconstant denominator');
        if (peek() === '(' || peek() === variable) throw new SyntaxError('Ambiguous denominator');
        terms = terms.map(term => divide(term, right[0]));
      } else {
        terms = multiplyPolynomials(terms, right);
      }
    }
    return terms;
  }
  function expression() {
    let terms = product();
    while (peek() === '+' || peek() === '-') {
      const negative = tokens[position++] === '-';
      const right = product();
      terms = addPolynomials(terms, negative ? right.map(negate) : right);
    }
    return terms;
  }
  try {
    const terms = expression();
    return position === tokens.length ? terms : null;
  } catch (error) {
    if (error instanceof SyntaxError || error instanceof RangeError) return null;
    throw error;
  }
}
