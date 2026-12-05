import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { expect, it } from 'vitest';

const src = fileURLToPath(new URL('../', import.meta.url));
const firebaseModules = new Set(['firebase', 'data/firestoreRepo', 'auth/firebaseAuth']);
const withoutExtension = (path: string) => path.replace(/\.[jt]sx?$/, '');

it('keeps static Firebase dependencies inside the dynamically loaded modules', () => {
  const violations: string[] = [];
  for (const entry of readdirSync(src, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !/\.tsx?$/.test(entry.name)) continue;
    const path = join(entry.parentPath, entry.name);
    const file = ts.createSourceFile(
      path,
      readFileSync(path, 'utf8'),
      ts.ScriptTarget.Latest,
      true,
    );
    const importer = relative(src, path);
    for (const statement of file.statements) {
      const specifier =
        ts.isImportDeclaration(statement) || ts.isExportDeclaration(statement)
          ? statement.moduleSpecifier
          : ts.isImportEqualsDeclaration(statement) &&
              ts.isExternalModuleReference(statement.moduleReference)
            ? statement.moduleReference.expression
            : undefined;
      if (!specifier || !ts.isStringLiteral(specifier)) continue;
      const target = specifier.text;
      if (target === 'firebase' || target.startsWith('firebase/')) {
        if (!firebaseModules.has(withoutExtension(importer)))
          violations.push(`${importer}: ${target}`);
      } else if (target.startsWith('.')) {
        const module = withoutExtension(relative(src, resolve(dirname(path), target)));
        if (firebaseModules.has(module)) violations.push(`${importer}: ${target}`);
      }
    }
  }
  expect(violations).toEqual([]);
});
