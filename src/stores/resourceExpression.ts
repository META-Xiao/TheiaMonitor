type BinaryOperator = [precedence: number, apply: (left: number, right: number) => number];

const operators: Record<string, BinaryOperator> = {
  '|': [1, (a, b) => a | b],
  '^': [2, (a, b) => a ^ b],
  '&': [3, (a, b) => a & b],
  '<<': [4, (a, b) => a << b],
  '>>': [4, (a, b) => a >> b],
  '>>>': [4, (a, b) => a >>> b],
  '+': [5, (a, b) => a + b],
  '-': [5, (a, b) => a - b],
  '*': [6, (a, b) => a * b],
  '/': [6, (a, b) => a / b],
  '%': [6, (a, b) => a % b],
};

/** Evaluate resource formulas without running JavaScript in the renderer. */
export function evaluateResourceExpression(
  source: string,
  res: readonly number[],
  env: Record<string, number>,
): number {
  const tokenPattern = /\s*(0[xX][\da-fA-F]+|0[bB][01]+|0[oO][0-7]+|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?|[a-zA-Z_$][\w$]*|>>>|>>|<<|[()[\]+*/%~^&|\-])/y;
  const input = source.trim();
  let token = '';

  function advance(): void {
    if (tokenPattern.lastIndex === input.length) {
      token = '';
      return;
    }
    const match = tokenPattern.exec(input);
    if (!match) throw new Error('Invalid resource expression token');
    token = match[1];
  }

  function expect(expected: string): void {
    if (token !== expected) throw new Error(`Expected ${expected}`);
    advance();
  }

  function readOperand(): number {
    const operand = token;
    if (!operand) throw new Error('Missing operand');
    advance();
    if (operand === '+') return readOperand();
    if (operand === '-') return -readOperand();
    if (operand === '~') return ~readOperand();
    if (operand === '(') {
      const value = readExpression(1);
      expect(')');
      return value;
    }
    if (operand === 'res') {
      expect('[');
      const index = readExpression(1);
      expect(']');
      if (!Number.isInteger(index) || index < 0 || !Number.isFinite(res[index])) {
        throw new Error('Missing resource field');
      }
      return res[index];
    }
    if (/^[\d.]/.test(operand)) return Number(operand);
    if (Object.prototype.hasOwnProperty.call(env, operand)) return env[operand];
    throw new Error('Unknown operand');
  }

  function readExpression(minPrecedence: number): number {
    let value = readOperand();
    while (Object.prototype.hasOwnProperty.call(operators, token)) {
      const [precedence, apply] = operators[token];
      if (precedence < minPrecedence) break;
      advance();
      value = apply(value, readExpression(precedence + 1));
    }
    return value;
  }

  try {
    advance();
    const value = readExpression(1);
    return token === '' && Number.isFinite(value) ? value : NaN;
  } catch {
    return NaN;
  }
}
