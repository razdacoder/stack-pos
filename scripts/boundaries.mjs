// The core boundary rules of spec 0004, as pure functions. `check-boundaries.mjs` runs them on
// the repo; `check-boundaries.test.mjs` tests them on small inputs.
import path from 'node:path';
import ts from 'typescript';

/** Packages that are core: they may never depend on a module package. */
export const CORE_PACKAGES = [
  '@stackpos/core',
  '@stackpos/db',
  '@stackpos/api-client',
  '@stackpos/config',
  '@stackpos/ui',
];
export const MODULE_PREFIX = '@stackpos/module-';

/**
 * Core areas for the word scan: each root, minus the excluded paths (relative to the root).
 * Generated files, docs, Markdown and module packages are never scanned.
 */
export const CORE_AREAS = [
  { root: 'packages/core', exclude: ['generated', 'fixtures', 'dist', 'node_modules'] },
  { root: 'packages/db/src', exclude: ['schema/modules'] },
  { root: 'packages/api-client/src', exclude: ['generated'] },
  // The shared UI kit is core (spec 0005): one kit for every vertical.
  { root: 'packages/ui', exclude: ['dist', 'node_modules', 'storybook-static'] },
  { root: 'apps/api/src', exclude: ['modules'] },
  { root: 'apps/api/test', exclude: ['modules'] },
  { root: 'apps/pos-desktop/src', exclude: ['modules'] },
  { root: 'apps/pos-desktop/src-tauri/src', exclude: ['modules'] },
  { root: 'apps/dashboard/src', exclude: ['modules', 'routes/_modules', 'routeTree.gen.ts'] },
  { root: 'crates/pos-types/src', exclude: ['generated.rs', 'open.rs'] },
  { root: 'crates/worker/src', exclude: [] },
];

export const SCANNED_EXTENSIONS = ['.ts', '.tsx', '.mts', '.mjs', '.js', '.rs'];
const ALWAYS_SKIPPED = [/(^|\/)generated(\/|$)/, /(^|\/)node_modules(\/|$)/, /(^|\/)dist(\/|$)/, /\.d\.ts$/];

/** Is this repo relative file inside a core area (and not excluded)? */
export function inCoreArea(file) {
  if (!SCANNED_EXTENSIONS.includes(path.extname(file))) return false;
  if (ALWAYS_SKIPPED.some((re) => re.test(file))) return false;
  return CORE_AREAS.some(({ root, exclude }) => {
    if (!file.startsWith(`${root}/`)) return false;
    const rest = file.slice(root.length + 1);
    return !exclude.some((ex) => rest === ex || rest.startsWith(`${ex}/`));
  });
}

/** Splits text into lowercase words: camelCase, PascalCase, snake, kebab and digits apart. */
export function splitWords(text) {
  return (text.match(/[A-Z]+(?![a-z])|[A-Z]?[a-z]+|[0-9]+/g) ?? []).map((w) => w.toLowerCase());
}

/** Does `word` match a banned word, also allowing an `s` or `es` suffix? */
export function matchesBanned(word, banned) {
  return banned.find((b) => word === b || word === `${b}s` || word === `${b}es`);
}

function lineOf(sourceFile, pos) {
  return sourceFile.getLineAndCharacterOfPosition(pos).line + 1;
}

/** Identifier and string words of a TypeScript or JavaScript file, comments ignored. */
export function tsWords(text, fileName) {
  const kind = fileName.endsWith('.tsx')
    ? ts.ScriptKind.TSX
    : fileName.endsWith('.ts') || fileName.endsWith('.mts')
      ? ts.ScriptKind.TS
      : ts.ScriptKind.JS;
  const sourceFile = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true, kind);
  const out = [];
  const push = (value, node) => {
    const line = lineOf(sourceFile, node.getStart(sourceFile));
    for (const word of splitWords(value)) out.push({ word, line });
  };
  const visit = (node) => {
    if (ts.isIdentifier(node) || ts.isPrivateIdentifier(node)) push(node.text, node);
    else if (
      ts.isStringLiteral(node) ||
      ts.isNoSubstitutionTemplateLiteral(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node) ||
      ts.isJsxText(node)
    ) {
      push(node.text, node);
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return out;
}

/** Identifier and string words of a Rust file, comments (including doc comments) ignored. */
export function rustWords(text) {
  const out = [];
  let line = 1;
  let i = 0;
  const pushText = (value, at) => {
    for (const word of splitWords(value)) out.push({ word, line: at });
  };
  while (i < text.length) {
    const c = text[i];
    const next = text[i + 1];
    if (c === '\n') {
      line += 1;
      i += 1;
    } else if (c === '/' && next === '/') {
      while (i < text.length && text[i] !== '\n') i += 1;
    } else if (c === '/' && next === '*') {
      let depth = 1;
      i += 2;
      while (i < text.length && depth > 0) {
        if (text[i] === '\n') line += 1;
        if (text[i] === '/' && text[i + 1] === '*') {
          depth += 1;
          i += 2;
        } else if (text[i] === '*' && text[i + 1] === '/') {
          depth -= 1;
          i += 2;
        } else i += 1;
      }
    } else if (c === '"' || (c === 'r' && (next === '"' || next === '#'))) {
      let hashes = 0;
      if (c === 'r') {
        i += 1;
        while (text[i] === '#') {
          hashes += 1;
          i += 1;
        }
        if (text[i] !== '"') continue;
      }
      i += 1;
      const start = line;
      let value = '';
      const close = `"${'#'.repeat(hashes)}`;
      while (i < text.length && !text.startsWith(close, i)) {
        if (hashes === 0 && text[i] === '\\') {
          value += ' ';
          i += 2;
          continue;
        }
        if (text[i] === '\n') line += 1;
        value += text[i];
        i += 1;
      }
      i += close.length;
      pushText(value, start);
    } else if (c === "'" && (text[i + 2] === "'" || (next === '\\' && text.indexOf("'", i + 2) - i <= 10))) {
      i = text.indexOf("'", i + 2) + 1;
    } else if (/[A-Za-z_]/.test(c)) {
      let j = i;
      while (j < text.length && /[A-Za-z0-9_]/.test(text[j])) j += 1;
      pushText(text.slice(i, j), line);
      i = j;
    } else i += 1;
  }
  return out;
}

/** Banned word hits in one core file's code, strings and path, minus allowlisted ones. */
export function wordHits(file, text, banned) {
  const words = file.endsWith('.rs') ? rustWords(text) : tsWords(text, file);
  const hits = [];
  for (const segment of file.split('/')) {
    for (const word of splitWords(segment.replace(/\.[^.]+$/, ''))) {
      const b = matchesBanned(word, banned);
      if (b) hits.push({ file, line: 0, word: b, rule: 'vertical-word-in-path' });
    }
  }
  for (const { word, line } of words) {
    const b = matchesBanned(word, banned);
    if (b) hits.push({ file, line, word: b, rule: 'vertical-word' });
  }
  return hits;
}

/** Splits hits into failures and allowlisted ones, and reports allowlist entries that matched nothing. */
export function applyAllowlist(hits, allow) {
  const used = new Set();
  const failures = [];
  for (const hit of hits) {
    const index = allow.findIndex((a) => a.path === hit.file && a.word === hit.word);
    if (index === -1) failures.push(hit);
    else used.add(index);
  }
  const stale = allow.filter((_, index) => !used.has(index));
  return { failures, stale };
}

/** Module specifiers a file imports (static, re export, dynamic with a literal). */
export function importsOf(text, fileName) {
  const sourceFile = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true);
  const out = [];
  const visit = (node) => {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      out.push({ spec: node.moduleSpecifier.text, line: lineOf(sourceFile, node.getStart(sourceFile)) });
    } else if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments[0] &&
      ts.isStringLiteralLike(node.arguments[0])
    ) {
      out.push({ spec: node.arguments[0].text, line: lineOf(sourceFile, node.getStart(sourceFile)) });
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return out;
}

const moduleOfPackage = (spec) =>
  spec.startsWith(MODULE_PREFIX) ? spec.slice(MODULE_PREFIX.length).split('/')[0] : null;

/** Where an app file sits relative to its app's module folders. */
function appPlace(file) {
  const m = /^apps\/([^/]+)\/(src|test)\/(.*)$/.exec(file);
  if (!m) return null;
  const [, app, dir, rest] = m;
  const modules = /^modules\/([^/]+)\//.exec(rest);
  const routes = /^routes\/_modules\/([^/]+)\//.exec(rest);
  return {
    app,
    dir,
    rest,
    moduleFolder: modules ? modules[1] : null,
    routeModule: routes ? routes[1] : null,
    inModules: rest.startsWith('modules/'),
  };
}

/** Import rule failures for one file (spec 0004, boundary check step 2). */
export function importFailures(file, imports) {
  const failures = [];
  const fail = (line, rule, message) => failures.push({ file, line, rule, message });
  const coreMatch = /^packages\/(core|db|api-client|config|ui)\//.exec(file);
  const modulePkg = /^packages\/modules\/([^/]+)\/src\/(.*)$/.exec(file);
  const place = appPlace(file);

  for (const { spec, line } of imports) {
    const importedModule = moduleOfPackage(spec);
    if (coreMatch && importedModule) {
      fail(
        line,
        'core-imports-module',
        `core imports ${spec}. Fix: move the shared logic into core without vertical words.`,
      );
    }
    if (modulePkg) {
      const [, own, rest] = modulePkg;
      if (importedModule && importedModule !== own) {
        fail(
          line,
          'module-imports-module',
          `module ${own} imports ${spec}. Fix: modules never import each other; share through core.`,
        );
      }
      if (spec === '@stackpos/db' || spec.startsWith('@stackpos/db/')) {
        fail(
          line,
          'module-imports-db',
          `module ${own} imports @stackpos/db. Fix: database code lives in apps/api/src/modules/${own}.`,
        );
      }
      if (
        rest.startsWith('domain/') &&
        !/\.(spec|test)\.[jt]sx?$/.test(rest) &&
        (spec === 'react' ||
          spec.startsWith('react/') ||
          spec.startsWith('@tauri-apps/') ||
          spec.startsWith('node:') ||
          spec === '@stackpos/ui' ||
          spec.startsWith('@stackpos/ui/'))
      ) {
        fail(
          line,
          'domain-not-pure',
          `module ${own} domain imports ${spec}. Fix: ./domain stays pure; put UI in ./till or ./dashboard.`,
        );
      }
    }
    if (place) {
      const resolved = spec.startsWith('.')
        ? path.posix.normalize(path.posix.join(path.posix.dirname(file), spec))
        : null;
      const modulesRoot = `apps/${place.app}/src/modules/`;
      const exempt = place.inModules || (place.dir === 'test' && place.rest.startsWith('modules/'));
      if (!exempt && !place.routeModule) {
        if (
          resolved &&
          resolved.startsWith(modulesRoot) &&
          !/^modules\/registry(\.[jt]sx?)?$/.test(resolved.slice(`apps/${place.app}/src/`.length))
        ) {
          fail(
            line,
            'app-imports-module-folder',
            `imports ${spec} from the modules folder. Fix: go through modules/registry.`,
          );
        }
        if (importedModule) {
          fail(
            line,
            'app-imports-module-package',
            `imports ${spec} outside the modules folder. Fix: only modules/registry and module folders import module packages.`,
          );
        }
      }
      if (place.moduleFolder && resolved && resolved.startsWith(modulesRoot)) {
        const target = resolved.slice(modulesRoot.length).split('/')[0];
        if (target !== place.moduleFolder && target !== 'registry' && !target.startsWith('registry.')) {
          fail(
            line,
            'module-folder-imports-module-folder',
            `module folder ${place.moduleFolder} imports modules/${target}. Fix: modules never import each other.`,
          );
        }
      }
      if (place.moduleFolder && importedModule && importedModule !== place.moduleFolder) {
        fail(line, 'module-folder-imports-module-package', `module folder ${place.moduleFolder} imports ${spec}.`);
      }
      if (place.routeModule && importedModule && importedModule !== place.routeModule) {
        fail(
          line,
          'route-imports-other-module',
          `routes/_modules/${place.routeModule} imports ${spec}. Fix: a module route imports only its own module.`,
        );
      }
    }
  }
  return failures;
}

/** Package graph failures (spec 0004, boundary check step 1). `packages` maps name to package.json. */
export function packageFailures(packages) {
  const failures = [];
  for (const [name, pkg] of Object.entries(packages)) {
    const deps = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies, ...pkg.peerDependencies });
    const ownModule = moduleOfPackage(name);
    for (const dep of deps) {
      const depModule = moduleOfPackage(dep);
      if (CORE_PACKAGES.includes(name) && depModule) {
        failures.push({ file: name, line: 0, rule: 'core-depends-on-module', message: `${name} depends on ${dep}.` });
      }
      if (ownModule && depModule && depModule !== ownModule) {
        failures.push({ file: name, line: 0, rule: 'module-depends-on-module', message: `${name} depends on ${dep}.` });
      }
      if (ownModule && dep === '@stackpos/db') {
        failures.push({
          file: name,
          line: 0,
          rule: 'module-depends-on-db',
          message: `${name} depends on @stackpos/db.`,
        });
      }
    }
    if (ownModule) {
      const key = pkg.stackpos?.key;
      if (key !== ownModule) {
        failures.push({
          file: name,
          line: 0,
          rule: 'module-key-mismatch',
          message: `${name} must declare "stackpos": { "key": "${ownModule}" }.`,
        });
      }
      if (!Array.isArray(pkg.stackpos?.vocabulary)) {
        failures.push({
          file: name,
          line: 0,
          rule: 'module-vocabulary-missing',
          message: `${name} must declare stackpos.vocabulary (an array).`,
        });
      }
    }
  }
  return failures;
}

/** Every banned word: module keys plus each module's declared vocabulary, lowercase. */
export function bannedWords(packages) {
  const words = new Set();
  for (const [name, pkg] of Object.entries(packages)) {
    if (!moduleOfPackage(name)) continue;
    if (pkg.stackpos?.key) words.add(String(pkg.stackpos.key).toLowerCase());
    for (const w of pkg.stackpos?.vocabulary ?? []) words.add(String(w).toLowerCase());
  }
  return [...words].sort((a, b) => a.localeCompare(b));
}
