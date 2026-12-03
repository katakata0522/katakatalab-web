import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import ts from 'typescript';

const tsCache = new Map();
const baseReq = createRequire(import.meta.url);
export const loadTsGraph = (entryPath) => {
  let full = path.resolve(entryPath);
  if (!full.endsWith('.ts') && fs.existsSync(full + '.ts')) full += '.ts';
  if (tsCache.has(full)) return tsCache.get(full);
  const src = fs.readFileSync(full, 'utf-8');
  const out = ts.transpileModule(src, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  const mod = { exports: {} };
  tsCache.set(full, mod.exports);
  const localReq = (id) =>
    id.startsWith('.') ? loadTsGraph(path.resolve(path.dirname(full), id)) : baseReq(id);
  const fn = new vm.Script(`(function(exports, require, module){${out}\n})`).runInThisContext();
  fn(mod.exports, localReq, mod);
  tsCache.set(full, mod.exports);
  return mod.exports;
};
