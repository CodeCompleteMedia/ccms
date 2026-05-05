import pc from 'picocolors';
import { loadRegistryIndex } from '../registry-loader.js';

export async function runList(): Promise<void> {
  const index = loadRegistryIndex();
  if (index.elements.length === 0) {
    console.log(pc.dim('No elements available.'));
    return;
  }
  console.log(pc.bold(`ccms registry — ${index.elements.length} element${index.elements.length === 1 ? '' : 's'}\n`));
  for (const el of index.elements) {
    console.log(`  ${pc.cyan(el.name)} ${pc.dim('v' + el.version)}  ${pc.dim('· ' + el.category)}`);
    console.log(`    ${el.description}`);
    console.log();
  }
  console.log(pc.dim('Install with `ccms add <name>`.'));
}
