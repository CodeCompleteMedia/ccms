import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join, basename, relative } from 'node:path';
import pc from 'picocolors';

export interface WriteOptions {
  force: boolean;
  dryRun?: boolean;
}

export interface WriteResult {
  written: string[];
  skipped: string[];
}

export function writeFiles(
  fileList: Array<{ from: string; to: string }>,
  opts: WriteOptions,
): WriteResult {
  const written: string[] = [];
  const skipped: string[] = [];

  for (const { from, to } of fileList) {
    const exists = existsSync(to);
    if (exists && !opts.force) {
      skipped.push(to);
      console.log(`  ${pc.yellow('skip')}    ${to} ${pc.dim('(use --force to overwrite)')}`);
      continue;
    }
    if (opts.dryRun) {
      console.log(`  ${pc.cyan('would')}   ${to}`);
      continue;
    }
    mkdirSync(dirname(to), { recursive: true });
    const content = readFileSync(from);
    writeFileSync(to, content);
    written.push(to);
    console.log(`  ${exists ? pc.yellow('update') : pc.green('write ')}  ${to}`);
  }

  return { written, skipped };
}

const SCHEMA_TPL = (collection: string, schemaImportPath: string, exportName: string): string =>
  `import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { ${exportName} } from '${schemaImportPath}';

export const collections = {
  [${exportName}.collection]: defineCollection({
    loader: glob({ pattern: '**/*.{md,mdx}', base: './src/content/${collection}' }),
    schema: ${exportName}.schema,
  }),
};
`;

/**
 * Merge an element's schema export into the project's content config.
 * Idempotent: refuses to add duplicate import lines.
 */
export function mergeContentConfig(opts: {
  projectRoot: string;
  contentConfigPath: string;
  schemaImportPath: string;
  exportName: string;
  collection: string;
  dryRun?: boolean;
}): 'created' | 'updated' | 'unchanged' {
  const target = opts.contentConfigPath;
  const importLine = `import { ${opts.exportName} } from '${opts.schemaImportPath}';`;
  const collectionLine = `  [${opts.exportName}.collection]: defineCollection({\n    loader: glob({ pattern: '**/*.{md,mdx}', base: './src/content/${opts.collection}' }),\n    schema: ${opts.exportName}.schema,\n  }),`;

  if (!existsSync(target)) {
    if (opts.dryRun) {
      console.log(`  ${pc.cyan('would')}   create ${target}`);
      return 'created';
    }
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(
      target,
      SCHEMA_TPL(opts.collection, opts.schemaImportPath, opts.exportName),
      'utf8',
    );
    console.log(`  ${pc.green('write ')}  ${target}`);
    return 'created';
  }

  const existing = readFileSync(target, 'utf8');
  if (existing.includes(importLine) && existing.includes(`${opts.exportName}.collection`)) {
    console.log(`  ${pc.dim('keep ')}   ${target} ${pc.dim('(schema already merged)')}`);
    return 'unchanged';
  }

  // Insert the import after the last existing import statement, then add the collection
  // entry inside the collections object literal.
  let next = existing;
  if (!next.includes(importLine)) {
    const importMatch = [...next.matchAll(/^import .+;$/gm)];
    if (importMatch.length > 0) {
      const last = importMatch[importMatch.length - 1];
      if (last && typeof last.index === 'number') {
        const insertAt = last.index + last[0].length;
        next = `${next.slice(0, insertAt)}\n${importLine}${next.slice(insertAt)}`;
      } else {
        next = `${importLine}\n${next}`;
      }
    } else {
      next = `${importLine}\n${next}`;
    }
  }

  // Add to collections object — find `export const collections = {` and append.
  const collMatch = next.match(/export\s+const\s+collections\s*=\s*\{/);
  if (collMatch && typeof collMatch.index === 'number') {
    const openBrace = collMatch.index + collMatch[0].length;
    next = `${next.slice(0, openBrace)}\n${collectionLine}${next.slice(openBrace)}`;
  } else {
    // No collections object — append a fresh one at end.
    next += `\n\nexport const collections = {\n${collectionLine}\n};\n`;
  }

  if (opts.dryRun) {
    console.log(`  ${pc.cyan('would')}   update ${target}`);
    return 'updated';
  }
  writeFileSync(target, next, 'utf8');
  console.log(`  ${pc.green('update')}  ${target} ${pc.dim('(schema merged)')}`);
  return 'updated';
}

export function relativeImport(from: string, to: string): string {
  let rel = relative(dirname(from), to).replace(/\\/g, '/');
  if (!rel.startsWith('.')) rel = `./${rel}`;
  rel = rel.replace(/\.tsx?$/, '');
  return rel;
}

export function deriveSampleTarget(opts: {
  contentPath: string;
  collection: string;
  sampleId: string;
  fromFile: string;
}): string {
  // Underscore prefix so Astro ignores the seed until the user renames it.
  const filename = `_${opts.sampleId}${basename(opts.fromFile).replace(/^[^.]+/, '')}`;
  return join(opts.contentPath, opts.collection, filename);
}
