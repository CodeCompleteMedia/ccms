import { isTokenLeaf } from './types.js';
import type { TokenNode, TokensFile } from './types.js';

function walk(node: TokenNode, path: string[], out: Map<string, string>): void {
  if (isTokenLeaf(node)) {
    out.set(`--${path.join('-')}`, node.value);
    return;
  }
  for (const [key, child] of Object.entries(node)) {
    walk(child, [...path, key], out);
  }
}

export function flattenTokens(tokens: TokensFile): Map<string, string> {
  const out = new Map<string, string>();
  for (const [key, node] of Object.entries(tokens)) {
    walk(node, [key], out);
  }
  return out;
}

export function tokensToCss(tokens: TokensFile, selector = ':root'): string {
  const flat = flattenTokens(tokens);
  const lines: string[] = [`${selector} {`];
  for (const [name, value] of flat) {
    lines.push(`  ${name}: ${value};`);
  }
  lines.push('}');
  return lines.join('\n');
}

export function tokensToTypeDeclaration(tokens: TokensFile): string {
  const flat = flattenTokens(tokens);
  const names = [...flat.keys()].map((n) => `'${n}'`).join(' | ');
  return `// generated — do not edit\nexport type CcmsTokenName = ${names || 'never'};\n`;
}
