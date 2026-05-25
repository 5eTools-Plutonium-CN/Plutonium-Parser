const fs = require('fs');
const path = require('path');
const vm = require('vm');

const PROJECT_ROOT = path.resolve(__dirname, '..');
const patchIndexPath = path.join(PROJECT_ROOT, 'patch/index.json');
const splitedDir = path.join(PROJECT_ROOT, 'plutonium-cn/js/splited');

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function readText(filePath) {
  return fs.readFileSync(filePath, 'utf8');
}

function parseExportedNames(content) {
  const exported = new Set();

  for (const match of content.matchAll(/^\s*export\s*\{([\s\S]*?)\};?\s*$/gm)) {
    match[1]
      .split(',')
      .map(it => it.trim())
      .filter(Boolean)
      .forEach(spec => {
        const aliasMatch = /^(.*?)\s+as\s+(.*)$/.exec(spec);
        exported.add((aliasMatch ? aliasMatch[2] : spec).trim());
      });
  }

  for (const match of content.matchAll(/^\s*export\s+(?:class|function|const|let|var)\s+([A-Za-z_$][A-Za-z0-9_$]*)/gm)) {
    exported.add(match[1]);
  }

  return [...exported];
}

function getImportStatements(content) {
  const statements = [];
  const lines = content.split('\n');
  let buffer = [];
  let isCollecting = false;

  for (const line of lines) {
    const trimmed = line.trim();

    if (!isCollecting) {
      if (!trimmed.startsWith('import ')) continue;
      buffer = [line];
      isCollecting = true;

      if (trimmed.includes(' from ') || /^import\s+['"][^'"]+['"];?$/.test(trimmed)) {
        statements.push(buffer.join('\n'));
        buffer = [];
        isCollecting = false;
      }
      continue;
    }

    buffer.push(line);
    if (trimmed.includes(' from ') || /^['"][^'"]+['"];?$/.test(trimmed)) {
      statements.push(buffer.join('\n'));
      buffer = [];
      isCollecting = false;
    }
  }

  return statements;
}

function parseImports(content) {
  const imports = [];

  for (const statement of getImportStatements(content)) {
    const bareMatch = /^\s*import\s+['"]([^'"]+)['"];?\s*$/.exec(statement);
    if (bareMatch) {
      imports.push({source: bareMatch[1], isBare: true, named: [], namespace: null, defaultImport: null});
      continue;
    }

    const fromMatch = /^\s*import\s+([\s\S]*?)\s+from\s+['"]([^'"]+)['"];?\s*$/.exec(statement.trim());
    if (!fromMatch) continue;

    const clause = (fromMatch[1] || '').trim();
    const named = [];
    let namespace = null;
    let defaultImport = null;

    const namedImportsMatch = /\{([\s\S]*?)\}/.exec(clause);
    if (namedImportsMatch) {
      namedImportsMatch[1]
        .split(',')
        .map(it => it.trim())
        .filter(Boolean)
        .forEach(spec => {
          const aliasMatch = /^(.*?)\s+as\s+(.*)$/.exec(spec);
          named.push({
            imported: (aliasMatch ? aliasMatch[1] : spec).trim(),
            local: (aliasMatch ? aliasMatch[2] : spec).trim(),
          });
        });
    }

    const clauseWithoutNamedImports = clause.replace(/\{[\s\S]*?\}/, '').trim();
    if (clauseWithoutNamedImports) {
      clauseWithoutNamedImports
        .split(',')
        .map(it => it.trim())
        .filter(Boolean)
        .forEach(part => {
          if (part.startsWith('* as ')) {
            namespace = part.replace(/^\* as /, '').trim();
            return;
          }
          defaultImport = part;
        });
    }

    imports.push({isBare: false, named, namespace, defaultImport});
  }

  return imports;
}

function createUniversalStub(label = 'stub') {
  let proxy = null;

  const base = function () {};
  const handler = {
    get(_target, prop) {
      if (prop === Symbol.toPrimitive) return () => 0;
      if (prop === 'then') return undefined;
      if (prop === 'toString') return () => `[Stub:${label}]`;
      if (prop === 'valueOf') return () => 0;
      if (prop === 'prototype') return {};
      if (prop === 'name') return label;
      if (prop === 'length') return 0;
      if (prop === Symbol.iterator) {
        return function* () {};
      }
      return proxy;
    },
    apply(_target, _thisArg, args) {
      if (!args.length) return proxy;
      if (args.length === 1) return args[0];
      return args[args.length - 1];
    },
    construct() {
      return proxy;
    },
    set() {
      return true;
    },
    has() {
      return true;
    },
    ownKeys() {
      return [];
    },
    getOwnPropertyDescriptor() {
      return {
        configurable: true,
        enumerable: true,
        writable: true,
        value: proxy,
      };
    },
  };

  proxy = new Proxy(base, handler);
  return proxy;
}

function createStorageStub() {
  const store = new Map();
  return {
    getItem: key => store.has(key) ? store.get(key) : null,
    setItem: (key, value) => {
      store.set(key, String(value));
    },
    removeItem: key => {
      store.delete(key);
    },
    clear: () => store.clear(),
  };
}

function getModuleExportNames(filePaths) {
  const exportedNames = new Set();

  for (const filePath of filePaths) {
    const raw = readText(filePath);
    parseExportedNames(raw).forEach(name => exportedNames.add(name));
  }

  return exportedNames;
}

function createContext({moduleExportNames = new Set()} = {}) {
  const stub = createUniversalStub();
  const context = vm.createContext({
    console,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    setImmediate,
    clearImmediate,
    URL,
    URLSearchParams,
    TextEncoder,
    TextDecoder,
    AbortController,
    AbortSignal,
    Buffer,
  });

  Object.assign(context, {
    Array,
    ArrayBuffer,
    BigInt,
    Boolean,
    Date,
    Error,
    EvalError,
    Float32Array,
    Float64Array,
    Infinity,
    Int8Array,
    Int16Array,
    Int32Array,
    Intl,
    JSON,
    Map,
    Math,
    NaN,
    Number,
    Object,
    Promise,
    Proxy,
    RangeError,
    ReferenceError,
    Reflect,
    RegExp,
    Set,
    String,
    Symbol,
    SyntaxError,
    TypeError,
    Uint8Array,
    Uint8ClampedArray,
    Uint16Array,
    Uint32Array,
    WeakMap,
    WeakSet,
    decodeURIComponent,
    encodeURIComponent,
    parseFloat,
    parseInt,
    isFinite,
    isNaN,
  });

  const foundryUtils = {
    mergeObject: (...args) => args.filter(Boolean).reduce((acc, it) => {
      if (it && typeof it === 'object' && !Array.isArray(it)) return {...acc, ...it};
      return acc;
    }, {}),
    deepClone: obj => obj == null ? obj : JSON.parse(JSON.stringify(obj)),
    randomID: () => 'stub-id',
    getProperty: (obj, key) => key.split('.').reduce((acc, part) => acc?.[part], obj),
    setProperty: (obj, key, value) => {
      const parts = key.split('.');
      let cur = obj;
      while (parts.length > 1) {
        const part = parts.shift();
        cur = (cur[part] ||= {});
      }
      cur[parts[0]] = value;
      return obj;
    },
  };

  const ApplicationV2 = class {};
  const mixinIdentity = Base => class extends Base {};

  Object.assign(context, {
    globalThis: context,
    window: context,
    self: context,
    document: {
      body: createUniversalStub('document.body'),
      documentElement: createUniversalStub('document.documentElement'),
      createElement: () => createUniversalStub('element'),
      querySelector: () => createUniversalStub('querySelector'),
      querySelectorAll: () => [],
      addEventListener: () => {},
      removeEventListener: () => {},
    },
    navigator: {
      userAgent: 'node-runtime-smoke',
      clipboard: createUniversalStub('clipboard'),
    },
    localStorage: createStorageStub(),
    sessionStorage: createStorageStub(),
    HTMLElement: class {},
    EventTarget: class {},
    CustomEvent: class {},
    Event: class {},
    Node: class {},
    DOMParser: class {
      parseFromString() {
        return {
          body: createUniversalStub('parsed.body'),
          querySelector: () => createUniversalStub('parsed.querySelector'),
        };
      }
    },
    MutationObserver: class {
      observe() {}
      disconnect() {}
    },
    ResizeObserver: class {
      observe() {}
      disconnect() {}
    },
    Image: class {},
    File: class {},
    Blob,
    fetch: async () => ({
      ok: true,
      json: async () => ({}),
      text: async () => '',
      blob: async () => new Blob([]),
      arrayBuffer: async () => new ArrayBuffer(0),
    }),
    $: (...args) => createUniversalStub(`$(${args[0] ?? ''})`),
    $$: (...args) => createUniversalStub(`$$(${args[0] ?? ''})`),
    jQuery: createUniversalStub('jQuery'),
    Handlebars: createUniversalStub('Handlebars'),
    ui: {
      notifications: {
        info() {},
        warn() {},
        error() {},
      },
      windows: {},
    },
    Hooks: {
      on() {},
      once() {},
      off() {},
      callAll() {},
    },
    game: {
      user: {isGM: true, role: 4, id: 'user'},
      users: [],
      settings: {
        get: () => null,
        set: async () => {},
        register() {},
        registerMenu() {},
      },
      keybindings: {register() {}},
      packs: new Map(),
      modules: new Map(),
      i18n: {localize: it => it},
      socket: {on() {}, emit() {}},
      system: {id: 'dnd5e'},
    },
    CONFIG: createUniversalStub('CONFIG'),
    foundry: {
      utils: foundryUtils,
      applications: {
        api: {
          ApplicationV2,
          HandlebarsApplicationMixin: mixinIdentity,
        },
        sheets: {
          journal: {
            JournalEntryPageHandlebarsSheet: class {},
          },
        },
      },
      documents: {
        collections: {
          CompendiumCollection: {
            createCompendium: async () => createUniversalStub('compendium'),
          },
        },
      },
      data: createUniversalStub('foundry.data'),
    },
    ApplicationV2,
    HandlebarsApplicationMixin: mixinIdentity,
    Actor: class {},
    Item: class {},
    JournalEntry: class {},
    RollTable: class {},
    Scene: class {},
    TokenDocument: class {},
    ActiveEffect: class {},
    CompendiumCollection: class {},
    FormApplication: class {},
    Dialog: class {},
    ContextMenu: class {},
    JournalEntryPageHandlebarsSheet: class {
      static EDIT_PARTS = {header: {}, footer: {}};
    },
    Cards: class {},
    Card: class {},
    TableResult: class {},
  });

  const Parser = {
    SKILL_TO_ATB_ABV: {
      acr: 'dex',
      arc: 'int',
    },
    ABIL_ABVS: ['str', 'dex', 'con', 'int', 'wis', 'cha'],
    ATB_ABV_TO_FULL: {
      str: 'Strength',
      dex: 'Dexterity',
      con: 'Constitution',
      int: 'Intelligence',
      wis: 'Wisdom',
      cha: 'Charisma',
    },
    CRS: ['0', '1/8', '1/4', '1/2', '1'],
    DMG_TYPES: ['acid', 'cold', 'fire'],
  };

  const Renderer = {
    generic: {
      FEATURE__SKILLS_ALL: [],
      FEATURE__TOOLS_ALL: [],
    },
    tag: {
      TAGS: [],
    },
    monster: {
      CHILD_PROPS_EXTENDED: [],
    },
    background: {
      pGetFluff: async () => null,
    },
    item: {
      pGetFluff: async () => null,
    },
    object: {
      pGetFluff: async () => null,
    },
    spell: {
      pGetFluff: async () => null,
    },
    trap: {
      pGetFluff: async () => null,
    },
    deck: {
      pGetFluff: async () => null,
    },
    recipe: {
      pGetFluff: async () => null,
    },
    vehicle: {
      pGetFluff: async () => null,
    },
  };

  Object.assign(context, {Parser, Renderer});

  const UtilEntityCreatureFeature = {
    CHILD_PROPS_FAUX: [],
    getNamespacedProp: prop => prop,
  };

  const UrlUtil = {
    PG_ITEMS: 'items',
    PG_RACES: 'races',
    PG_SPELLS: 'spells',
    PAGE_TO_PROPS: {
      items: ['item'],
      races: [],
      spells: ['spell'],
    },
  };

  Object.assign(context, {UtilEntityCreatureFeature, UrlUtil});

  const fallbackGlobalNames = [
    'Filter',
    'MiscUtil',
    'UrlUtil',
    'SortUtil',
    'CollectionUtil',
    'ComponentUiUtil',
    'Util',
    'InputUiUtil',
    'DataUtil',
    'DataLoader',
    'SourceUtil',
    'BaseComponent',
    'RenderableCollectionBase',
    'ListItem',
    'List',
    'ListSelectClickHandlerBase',
    'CryptUtil',
    'StorageUtil',
    'VeCt',
    'UtilFoundryId',
    'UtilWalker',
    'UtilActors',
    'DataUtil',
    'BrewUtil2',
    'PrereleaseUtil',
    'ExcludeUtil',
    'BlocklistUi',
    'PageFilterRaces',
    'PageFilterActions',
    'PageFilterBackgrounds',
    'PageFilterVehicles',
    'PageFilterBestiary',
    'PageFilterBestiaryFvtt',
    'PageFilterBase',
    'ModalFilterBase',
    'PageFilterClassesRaw',
    'PageFilterClassesRawFvtt',
    'PageFilterBastions',
    'PageFilterConditionsDiseases',
    'PageFilterCultsBoons',
    'PageFilterCharCreationOptions',
    'PageFilterDecks',
    'PageFilterDeities',
    'PageFilterFeats',
    'PageFilterItems',
    'PageFilterLanguages',
    'PageFilterObjects',
    'PageFilterOptionalFeatures',
    'PageFilterPsionics',
    'PageFilterRecipes',
    'PageFilterRewards',
    'PageFilterSpells',
    'PageFilterTables',
    'PageFilterTrapsHazards',
    'PageFilterVariantRules',
    'RangeFilter',
    'SourceFilter',
    'ModalFilterSpellsFvtt',
    'ModalFilterBackgroundsFvtt',
    'ModalFilterClassesFvtt',
    'ModalFilterFeatsFvtt',
    'ModalFilterRacesFvtt',
    'ModalFilterItemsFvtt',
    'ImplementationRegistryBase',
    'MixinModalFilterFvtt',
    'RenderableCollectionGenericRows',
    'RenderableCollectionSelectClickHandler',
    'VeLock',
    'MenuToolInfo',
    'ActorItemCleaner',
    'LootGenUi',
    'LootGenOutput',
    'DataConverterFeat',
    'DataConverterCreatureFeature',
    'DataConverterVehicleFeature',
    'DataPipelinesListBase',
    'ImportCustomizerBase',
    'ImportEntryManager',
    'SideDataInterfaceBackground',
    'SideDataInterfaceRace',
    'ImageFetcherRace',
    'ThreeDiTokenAdapterVehicle',
    'DescriptionRendererHookBase',
    'CONFIG_ACTION',
    'CONFIG_BACKGROUND',
    'CONFIG_ADVENTURE',
    'CONFIG_BACKGROUND_FEATURE',
    'CONFIG_BOOK',
    'CONFIG_CHAR_CREATION_OPTION',
    'CONFIG_CLASS',
    'CONFIG_CLASS_SUBCLASS_FEATURE',
    'CONFIG_CONDITION_DISEASE',
    'CONFIG_CREATURE',
    'CONFIG_CREATURE_FEATURE',
    'CONFIG_CULT_BOON',
    'CONFIG_DECK',
    'CONFIG_DEITY',
    'CONFIG_HAZARD',
    'CONFIG_LANGUAGE',
    'CONFIG_MAP',
    'CONFIG_OBJECT',
    'CONFIG_VARIANTRULE',
    'CONFIG_OPTIONALFEATURE',
    'CONFIG_PSIONIC',
    'CONFIG_RACE',
    'CONFIG_RACE_FEATURE',
    'CONFIG_RECIPE',
    'CONFIG_SPELL',
    'CONFIG_REWARD',
    'CONFIG_ROLLABLE_TABLE',
    'CONFIG_TRAP',
    'CONFIG_VEHICLE',
    'CONFIG_VEHICLE_UPGRADE',
    'CONFIG_FACILITY',
    'CollectionFolderizer',
    'CollectionOwnershipUpdater',
    'DocumentEmbeddedDocumentCleaner',
    'ImporterSpell',
    'ImportItemUnarmedStrike',
    'DataConverterObjectFeature',
    'DataConverterTrapFeature',
    'AppFilter',
    'ChooseImporter',
    'ImportExplodableActorEntry',
    'TokenInfoGetterEntity',
    'SubjectInfoGetterBase',
    'TokenFetcherBase',
    'ActivityBuilderSpellBase',
    'ActivityBuilderBase',
    'ImportCustomizerActor',
    'CollectionCleaner',
    'CollectionDeduplicator',
    'ShowSheet',
    'ActorSpellPreparedToggler',
    'CONFIG_SEARCH_INDEX_PRERELEASE_BREW',
    'ModalFilterBackgrounds',
    'ModalFilterClasses',
    'ModalFilterFeats',
    'ModalFilterRaces',
    'ModalFilterSpells',
    'ModalFilterItems',
    'ListUiPreviewButtonHandlerBase',
  ];

  fallbackGlobalNames.forEach(name => {
    if (moduleExportNames.has(name)) return;
    if (!(name in context)) context[name] = createUniversalStub(name);
  });

  if (!moduleExportNames.has('ImplementationRegistryDataPipelinesList') && !('ImplementationRegistryDataPipelinesList' in context)) {
    context.ImplementationRegistryDataPipelinesList = {
      get: () => ({register: () => createUniversalStub('ImplementationRegistryDataPipelinesList.register')}),
    };
  }

  Array.prototype.mergeMap ||= function (fn) {
    return Object.assign({}, ...this.map(fn));
  };
  context.Array.prototype.mergeMap ||= function (fn) {
    return Object.assign({}, ...this.map(fn));
  };
  Object.prototype.mergeMap ||= function (fn) {
    return Object.assign({}, ...Object.values(this).map(fn));
  };
  Array.prototype.first ||= function (fn) {
    if (fn == null) return this[0];
    return this.find(fn);
  };
  context.Array.prototype.first ||= function (fn) {
    if (fn == null) return this[0];
    return this.find(fn);
  };

  if (!context.foundry.applications.sheets.journal.JournalEntryPageHandlebarsSheet.EDIT_PARTS) {
    context.foundry.applications.sheets.journal.JournalEntryPageHandlebarsSheet.EDIT_PARTS = {header: {}, footer: {}};
  }

  vm.runInContext(`
    if (!Array.prototype.mergeMap) {
      Array.prototype.mergeMap = function (fn) {
        return Object.assign({}, ...this.map(fn));
      };
    }

    if (!Object.prototype.mergeMap) {
      Object.prototype.mergeMap = function (fn) {
        return Object.assign({}, ...Object.values(this).map(fn));
      };
    }

    if (!Array.prototype.first) {
      Array.prototype.first = function (fn) {
        if (fn == null) return this[0];
        return this.find(fn);
      };
    }

    if (
      globalThis.foundry?.applications?.sheets?.journal?.JournalEntryPageHandlebarsSheet
      && !globalThis.foundry.applications.sheets.journal.JournalEntryPageHandlebarsSheet.EDIT_PARTS
    ) {
      globalThis.foundry.applications.sheets.journal.JournalEntryPageHandlebarsSheet.EDIT_PARTS = {header: {}, footer: {}};
    }
  `, context);

  return context;
}

function assignImportStubs(content, context) {
  for (const imp of parseImports(content)) {
    if (imp.isBare) continue;

    if (imp.defaultImport && !(imp.defaultImport in context)) {
      context[imp.defaultImport] = createUniversalStub(imp.defaultImport);
    }

    if (imp.namespace && !(imp.namespace in context)) {
      context[imp.namespace] = createUniversalStub(imp.namespace);
    }

    for (const spec of imp.named) {
      if (spec.local in context) continue;
      if (spec.local === 'UtilEntityBase') {
        context[spec.local] = class UtilEntityBase {
          static _PropNamespacer = {getNamespacedProp: prop => prop};
          static getNamespacedProp(prop) { return this._PropNamespacer.getNamespacedProp(prop); }
          static getCompendiumAliases() { return []; }
          static getEntityAliases() { return []; }
        };
        continue;
      }
      if (spec.local === 'UtilEntityPropNamespacer') {
        context[spec.local] = class UtilEntityPropNamespacer {
          static getNamespacedProp(prop) { return prop; }
        };
        continue;
      }
      context[spec.local] = createUniversalStub(spec.local);
    }
  }
}

function stripModuleSyntax(content) {
  let out = content;

  for (const statement of getImportStatements(content)) {
    out = out.replace(statement, '');
  }

  out = out.replace(/^\s*export\s*\{[\s\S]*?\};?\s*$/gm, '');
  out = out.replace(/^\s*export\s+(class|function|const|let|var)\s+/gm, '$1 ');

  return out;
}

async function evaluateEntry(filePath, context) {
  const raw = readText(filePath);
  const exportedNames = parseExportedNames(raw);
  assignImportStubs(raw, context);
  const captureExportStatements = exportedNames
    .map(name => `globalThis.__smokeExports[${JSON.stringify(name)}] = typeof ${name} !== "undefined" ? ${name} : undefined;`)
    .join('\n');
  const source = `
if (!Array.prototype.mergeMap) {
  Array.prototype.mergeMap = function (fn) {
    return Object.assign({}, ...this.map(fn));
  };
}
if (!Object.prototype.mergeMap) {
  Object.prototype.mergeMap = function (fn) {
    return Object.assign({}, ...Object.values(this).map(fn));
  };
}
if (!Array.prototype.first) {
  Array.prototype.first = function (fn) {
    if (fn == null) return this[0];
    return this.find(fn);
  };
}
globalThis.__smokeExports = {};
${stripModuleSyntax(raw)}
${captureExportStatements}`;
  const script = new vm.Script(source, {filename: filePath});
  script.runInContext(context, {timeout: 1000});

  return {
    raw,
    exportedNames,
    exportedValues: context.__smokeExports || {},
  };
}

function shouldInstantiateExport(name, value) {
  if (typeof value !== 'function') return false;
  if (!/^(Importer|ImportList|ImportCustomizer)/.test(name)) return false;
  if (['ImporterCreature', 'ImportListCreature', 'ImportListCreatureFeature', 'ImportListMap'].includes(name)) return false;
  return true;
}

function getInstantiationArgs(name, context) {
  if (/^ImportCustomizer/.test(name)) {
    return [[], () => {}, {titleSearch: 'smoke', isActor: false}];
  }

  if (/^ImportList/.test(name)) return [{}];
  if (/^Importer/.test(name)) return [];

  return [];
}

function instantiateExports({filePath, context, raw, exportedValues}) {
  const failures = [];
  const exportedNames = parseExportedNames(raw);

  for (const name of exportedNames) {
    const value = exportedValues?.[name] ?? context[name];
    if (!shouldInstantiateExport(name, value)) continue;

    try {
      const args = getInstantiationArgs(name, context);
      // eslint-disable-next-line no-new
      new value(...args);
    } catch (err) {
      failures.push({
        file: path.relative(PROJECT_ROOT, filePath),
        exportName: name,
        message: err?.stack || String(err),
      });
    }
  }

  return failures;
}

async function main() {
  const rules = readJson(patchIndexPath);
  const rewrittenFvttFiles = rules
    .filter(it => it.mode === 'fvtt' && it.rewrite && it.file)
    .map(it => path.join(splitedDir, it.file));
  const moduleExportNames = getModuleExportNames(rewrittenFvttFiles);

  const entries = [...rewrittenFvttFiles];
  const failures = [];
  const successes = [];
  let instantiationChecks = 0;

  for (const filePath of entries) {
    try {
      const context = createContext({moduleExportNames});
      const {raw, exportedValues} = await evaluateEntry(filePath, context);
      const instantiationFailures = instantiateExports({filePath, context, raw, exportedValues});
      instantiationChecks += parseExportedNames(raw)
        .filter(name => shouldInstantiateExport(name, exportedValues?.[name] ?? context[name]))
        .length;
      if (instantiationFailures.length) {
        failures.push(...instantiationFailures);
        continue;
      }
      successes.push(path.relative(PROJECT_ROOT, filePath));
    } catch (err) {
      failures.push({
        file: path.relative(PROJECT_ROOT, filePath),
        message: err?.stack || String(err),
      });
    }
  }

  console.log(`Smoke-evaluated entries: ${entries.length}`);
  console.log(`Successful: ${successes.length}`);
  console.log(`Instantiation checks: ${instantiationChecks}`);
  console.log('Bundle.js is intentionally skipped here; this smoke test targets externalized fvtt ESM modules only.');
  if (successes.length) {
    console.log('\nSample successful entries:');
    successes.slice(0, 10).forEach(it => console.log(`- ${it}`));
  }

  if (failures.length) {
    console.error(`\nRuntime smoke found ${failures.length} failure(s):`);
    failures.forEach(({file, message}) => {
      console.error(`\n[${file}]`);
      console.error(message);
    });
    process.exit(1);
  }

  console.log('\nRuntime smoke passed.');
}

main().catch(err => {
  console.error(err?.stack || String(err));
  process.exit(1);
});
