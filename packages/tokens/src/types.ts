export interface TokenLeaf {
  value: string;
  description?: string;
}

export type TokenNode = TokenLeaf | { [key: string]: TokenNode };

export type TokensFile = Record<string, TokenNode>;

export function isTokenLeaf(node: TokenNode): node is TokenLeaf {
  return typeof node === 'object' && node !== null && 'value' in node && typeof (node as TokenLeaf).value === 'string';
}
