import fs from 'node:fs';
import path from 'node:path';
import { ZipArchive } from 'archiver';

export async function createProjectZip(
  outputPath = path.resolve(process.cwd(), 'campusspace-source.zip'),
): Promise<string> {
  const rootDir = process.cwd();
  const excluded = new Set([
    'node_modules',
    'dist',
    '.git',
    'data',
    '.env',
    path.basename(outputPath),
  ]);

  const output = fs.createWriteStream(outputPath);
  const archive = new ZipArchive({ zlib: { level: 9 } });

  return new Promise((resolve, reject) => {
    output.on('close', () => resolve(outputPath));
    archive.on('error', reject);
    archive.pipe(output);

    const entries = fs.readdirSync(rootDir, { withFileTypes: true });
    for (const entry of entries) {
      if (excluded.has(entry.name) || entry.name.endsWith('.zip')) continue;
      const fullPath = path.resolve(rootDir, entry.name);
      if (entry.isDirectory()) {
        archive.directory(fullPath, entry.name);
      } else if (entry.isFile()) {
        archive.file(fullPath, { name: entry.name });
      }
    }

    void archive.finalize();
  });
}

const isCli =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1]?.endsWith('create-zip.ts');

if (isCli) {
  createProjectZip()
    .then((p) => console.log(`Created project archive at ${p}`))
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
