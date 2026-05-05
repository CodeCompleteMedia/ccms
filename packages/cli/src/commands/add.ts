import { existsSync } from 'node:fs';
import { join } from 'node:path';
import pc from 'picocolors';
import { detectProject } from '../project-detect.js';
import { loadElement } from '../registry-loader.js';
import {
  writeFiles,
  mergeContentConfig,
  relativeImport,
  deriveSampleTarget,
} from '../file-writer.js';
import { addDependencies, installCommand } from '../package-deps.js';
import { extendTokens } from '../tokens-extend.js';

export interface AddOptions {
  force: boolean;
  dryRun: boolean;
  skipDeps: boolean;
}

export async function runAdd(name: string, opts: AddOptions): Promise<void> {
  const ctx = detectProject();
  const { entry, root: elementRoot } = loadElement(name);

  console.log(`${pc.bold('ccms add')} ${pc.cyan(entry.name)} ${pc.dim('v' + entry.version)} ${pc.dim('→')} ${ctx.root}\n`);

  const targetDir = join(ctx.root, ctx.config.componentsPath, entry.name);
  const fileList: Array<{ from: string; to: string }> = [];

  /** All schema entries to merge — supports a single file exporting multiple collections. */
  const schemaMerges: Array<{ target: string; exportName: string; collection: string }> = [];
  /** Track written paths so the same source file isn't queued twice (multi-schema files). */
  const writtenPaths = new Set<string>();

  for (const file of entry.files) {
    const from = join(elementRoot, file.path);
    const to = join(targetDir, file.path);
    if (!writtenPaths.has(to)) {
      fileList.push({ from, to });
      writtenPaths.add(to);
    }
    if (file.type === 'schema' && file.exportName) {
      schemaMerges.push({
        target: to,
        exportName: file.exportName,
        collection: file.collection ?? entry.content?.collection ?? entry.name,
      });
    }
  }

  console.log(pc.dim(`Files (${fileList.length}):`));
  const writeResult = writeFiles(fileList, { force: opts.force, dryRun: opts.dryRun });

  // Sample seed.
  if (entry.content) {
    const sampleFrom = join(elementRoot, entry.content.sample);
    if (existsSync(sampleFrom)) {
      const sampleTo = deriveSampleTarget({
        contentPath: join(ctx.root, ctx.config.contentPath),
        collection: entry.content.collection,
        sampleId: entry.content.sampleId,
        fromFile: sampleFrom,
      });
      console.log(pc.dim('\nSample content:'));
      writeFiles([{ from: sampleFrom, to: sampleTo }], {
        force: opts.force,
        dryRun: opts.dryRun,
      });
    }
  }

  // Schema merge into content.config.ts (or content/config.ts).
  // Iterates ALL schema entries — supports elements with multiple collections.
  if (schemaMerges.length > 0) {
    console.log(pc.dim('\nContent config:'));
    const contentConfigCandidates = [
      join(ctx.root, 'src/content.config.ts'),
      join(ctx.root, 'src/content/config.ts'),
    ];
    const contentConfigTarget =
      contentConfigCandidates.find((p) => existsSync(p)) ?? contentConfigCandidates[0]!;
    for (const merge of schemaMerges) {
      const importPath = relativeImport(contentConfigTarget, merge.target);
      mergeContentConfig({
        projectRoot: ctx.root,
        contentConfigPath: contentConfigTarget,
        schemaImportPath: importPath,
        exportName: merge.exportName,
        collection: merge.collection,
        dryRun: opts.dryRun,
      });
    }
  }

  // Tokens: add any tokens the element declares but the consumer's
  // ccms.tokens.json doesn't yet have. Never overwrite existing values.
  const requiredTokens = entry.tokens ?? [];
  if (requiredTokens.length > 0) {
    const { added: addedTokens, missingDefault } = extendTokens({
      projectRoot: ctx.root,
      requiredTokens,
      dryRun: opts.dryRun,
    });
    if (addedTokens.length > 0 || missingDefault.length > 0) {
      console.log(pc.dim('\nTokens:'));
      if (addedTokens.length > 0) {
        console.log(`  ${pc.green('extended')}  ccms.tokens.json (+${addedTokens.length})`);
      }
      if (missingDefault.length > 0) {
        console.log(
          pc.yellow(
            `  ${missingDefault.length} token(s) referenced by this element have no default; add them manually:\n      ${missingDefault.join(', ')}`,
          ),
        );
      }
    }
  }

  // npm dependencies.
  let depsToInstall: string[] = [];
  if (!opts.skipDeps && !opts.dryRun) {
    const npmDeps = entry.dependencies?.npm ?? {};
    if (Object.keys(npmDeps).length > 0) {
      console.log(pc.dim('\nDependencies:'));
      const result = addDependencies(ctx, npmDeps);
      depsToInstall = result.added;
    }
  }

  // Astro integrations: print the exact astro.config snippet to add. We don't
  // edit astro.config.* directly — it's the consumer's source of truth and may
  // use a non-trivial export shape (TS, function calls, comments).
  const integrations = entry.dependencies?.astroIntegrations ?? [];
  if (integrations.length > 0) {
    console.log(pc.dim('\nAstro integrations:'));
    for (const integ of integrations) {
      const slug = integ.replace('@astrojs/', '');
      const fnName = slug.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      console.log(`  ${pc.yellow('→')} ${pc.cyan(integ)}`);
      console.log(pc.dim(`      import ${fnName} from '${integ}';`));
      console.log(pc.dim(`      // then add ${fnName}() to integrations in astro.config.*`));
    }
  }

  // Summary + next steps.
  console.log(`\n${pc.green('✓')} ${pc.bold(entry.name)} added.`);
  if (depsToInstall.length > 0) {
    console.log(`  Next: ${pc.cyan(installCommand(ctx))}`);
  }
  console.log(`  Use it:`);
  console.log(
    pc.dim(
      `    ---\n    import ${cap(entry.name)} from '${importExampleFrom(ctx, entry.name)}';\n    ---\n    <${cap(entry.name)} entry="${entry.content?.sampleId ?? 'home'}" />`,
    ),
  );
  if (entry.content) {
    console.log(
      `  Rename ${pc.cyan('src/content/' + entry.content.collection + '/_' + entry.content.sampleId + '.md')} → ${pc.cyan(entry.content.sampleId + '.md')} to activate the sample.`,
    );
  }

  if (writeResult.skipped.length > 0 && !opts.force) {
    console.log(
      pc.yellow(`\n  ${writeResult.skipped.length} file(s) skipped. Re-run with --force to overwrite.`),
    );
  }
}

function cap(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function importExampleFrom(ctx: { config: { componentsPath: string } }, name: string): string {
  const path = ctx.config.componentsPath.replace(/^src\//, '../');
  return `${path}/${name}/${cap(name)}.astro`;
}
