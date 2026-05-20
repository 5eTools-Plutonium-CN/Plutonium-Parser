const fs = require('fs');
const path = require('path');

const PROJECT_ROOT = path.resolve(__dirname, '..');
const originBundlePath = path.join(PROJECT_ROOT, 'plutonium_origin/js/Bundle.js');
const targetBundlePath = path.join(PROJECT_ROOT, 'plutonium-cn/js/Bundle.js');

const ANCHORS = [
  {
    id: 'util',
    label: 'Util',
    originNeedle: 'class Util {',
    targetNeedles: [
      'class Util {',
      "import {Util, LGT, LGTD} from './splited/fvtt/core/util-foundry.js';",
    ],
    isAllowExternalized: true,
  },
  {
    id: 'utilVersions',
    label: 'UtilVersions',
    originNeedle: 'class UtilVersions {',
    targetNeedles: [
      'class UtilVersions {',
      "import {UtilVersions, UtilGameSettings, Dnd5eUtil, Consts, JqueryExtension, UtilDocumentSheet, UtilDocumentEffects, UtilDocumentFlags, UtilCompat, ACTOR_MODEL_BAR_ATTRIBUTES__NPC, ACTOR_MODEL_BAR_ATTRIBUTES__CHARACTER, ACTOR_MODEL_BAR_ATTRIBUTES__VEHICLE} from './splited/fvtt/core/util-versions.js';",
    ],
    isAllowExternalized: true,
  },
  {
    id: 'configConsts',
    label: 'ConfigConsts',
    originNeedle: 'class ConfigConsts {',
    targetNeedles: [
      'class ConfigConsts {',
      "import {ConfigConsts} from './splited/fvtt/core/config-consts.js';",
    ],
    isAllowExternalized: true,
  },
  {
    id: 'utilHooks',
    label: 'UtilHooks',
    originNeedle: 'class UtilHooks {',
    targetNeedles: [
      'class UtilHooks {',
      "import {UtilHooks, UtilLibWrapper, GameStorage, UtilPrePreInit, ConfigUtilsSettings, UtilJquery, UtilApplications, MixinHidableApplication} from './splited/fvtt/core/util-hooks-applications.js';",
    ],
    isAllowExternalized: true,
  },
  {
    id: 'configSettings',
    label: 'ConfigSettings',
    originNeedle: 'class ConfigSettingInfoBase {',
    targetNeedles: [
      'class ConfigSettingInfoBase {',
      "import {Config, Config$1, ConfigSettingInfoFactory} from './splited/fvtt/core/config-settings.js';",
    ],
    isAllowExternalized: true,
  },
  {
    id: 'vetoolsCore',
    label: 'VetoolsCore',
    originNeedle: 'class UtilDataLoadExcludes {',
    targetNeedles: [
      'class UtilDataLoadExcludes {',
      "import {UtilDataLoadExcludes, UtilPrereleaseBrewIndices, VetoolsLinks, Vetools, UtilImage, UtilBackend} from './splited/fvtt/core/vetools-core.js';",
    ],
    isAllowExternalized: true,
  },
  {
    id: 'dataPipelineUi',
    label: 'DataPipelineUi',
    originNeedle: 'class DataPipelineUi {',
    targetNeedles: [
      'class DataPipelineUi {',
      "import {AppFilter, DocumentCollectionAppFilter, CompendiumListAppFilter, AppSourceSelectorMulti, ImplementationRegistryDataPipelinesList, UtilWorldDataSourceSelector} from './splited/fvtt/data/data-pipeline-ui.js';",
    ],
    isAllowExternalized: true,
  },
  {
    id: 'worldDataSourceSelector',
    label: 'WorldDataSourceSelector',
    originNeedle: 'class WorldDataSourceSelector extends HandlebarsApplicationMixin$7(ApplicationV2$7) {',
    targetNeedles: [
      'class WorldDataSourceSelector extends HandlebarsApplicationMixin$7(ApplicationV2$7) {',
      "import {WorldDataSourceSelector, WorldDataSourceSelector$1} from './splited/fvtt/world/world-data-source-selector.js';",
    ],
    isAllowExternalized: true,
  },
  {
    id: 'utilWorldContentBlocklist',
    label: 'UtilWorldContentBlocklist',
    originNeedle: 'class UtilWorldContentBlocklist {',
    targetNeedles: [
      'class UtilWorldContentBlocklist {',
      "import {UtilWorldContentBlocklist, WorldContentBlocklistSourceSelector, WorldContentBlocklist, WorldContentBlocklist$1} from './splited/fvtt/world/world-content-blocklist.js';",
    ],
    isAllowExternalized: true,
  },
  {
    id: 'importSpecialImagePreloader',
    label: 'ImportSpecialImagePreloader',
    originNeedle: 'class ImportSpecialImagePreloader extends HandlebarsApplicationMixin$4(ApplicationV2$4) {',
    targetNeedles: [
      'class ImportSpecialImagePreloader extends HandlebarsApplicationMixin$4(ApplicationV2$4) {',
      "import {ImportSpecialImagePreloader} from './splited/fvtt/world/import-special-image-preloader.js';",
    ],
    isAllowExternalized: true,
  },
  {
    id: 'contentUpdater',
    label: 'ContentUpdater',
    originNeedle: 'class ContentUpdaterConsts {',
    targetNeedles: [
      'class ContentUpdaterConsts {',
      "import {ContentUpdaterSourceSelector, APP_TITLE} from './splited/fvtt/world/content-updater.js';",
    ],
    isAllowExternalized: true,
  },
  {
    id: 'patcherToken',
    label: 'Patcher_Token',
    originNeedle: 'class Patcher_Token {',
    targetNeedles: [
      'class Patcher_Token {',
      "import {Patcher_Token} from './splited/fvtt/patcher/patcher-token.js';",
    ],
    isAllowExternalized: true,
  },
  {
    id: 'patcherChatMessage',
    label: 'Patcher_ChatMessage',
    originNeedle: 'class Patcher_ChatMessage {',
    targetNeedles: [
      'class Patcher_ChatMessage {',
      "import {Patcher_ChatMessage} from './splited/fvtt/patcher/patcher-chat-message.js';",
    ],
    isAllowExternalized: true,
  },
  {
    id: 'patcherTextEditor',
    label: 'Patcher_TextEditor',
    originNeedle: 'class Patcher_TextEditor {',
    targetNeedles: [
      'class Patcher_TextEditor {',
      "import {Patcher_TextEditor} from './splited/fvtt/patcher/patcher-texteditor.js';",
    ],
    isAllowExternalized: true,
  },
  {
    id: 'patcherSettingsConfig',
    label: 'Patcher_SettingsConfig',
    originNeedle: 'class Patcher_SettingsConfig {',
    targetNeedles: [
      'class Patcher_SettingsConfig {',
      "import {Patcher_SettingsConfig} from './splited/fvtt/patcher/patcher-settings-config.js';",
    ],
    isAllowExternalized: true,
  },
  {
    id: 'patcherCanvasAnimation',
    label: 'Patcher_CanvasAnimation',
    originNeedle: 'class Patcher_CanvasAnimation {',
    targetNeedles: [
      'class Patcher_CanvasAnimation {',
      "import {Patcher_CanvasAnimation} from './splited/fvtt/patcher/patcher-canvas-animation.js';",
    ],
    isAllowExternalized: true,
  },
  {
    id: 'patcherJquery',
    label: 'Patcher_Jquery',
    originNeedle: 'class Patcher_Jquery {',
    targetNeedles: [
      'class Patcher_Jquery {',
      "import {Patcher_Jquery} from './splited/fvtt/patcher/patcher-jquery.js';",
    ],
    isAllowExternalized: true,
  },
  {
    id: 'utilFolders',
    label: 'UtilFolders',
    originNeedle: 'class UtilFolders {',
    targetNeedles: [
      'class UtilFolders {',
      "import {UtilFolders, UtilJournalEntries, UtilFolderPathBuilder, FolderIdMeta, FolderPathMeta} from './splited/fvtt/base/util-folders.js';",
    ],
    isAllowExternalized: true,
  },
  {
    id: 'const',
    label: 'Const',
    originNeedle: 'class Const {',
    targetNeedles: [
      'class Const {',
      "import {Const} from '../art-js/Const.js'",
    ],
    isAllowExternalized: true,
  },
  {
    id: 'artBrowserBackendClient',
    label: 'ArtBrowserBackendClient',
    originNeedle: 'class ArtBrowserBackendClient {',
    targetNeedles: [
      'class ArtBrowserBackendClient {',
      "import {ArtBrowserBackendClient, ArtBrowserFvtt, ArtBrowserApp, ConfigGameSettingsStub, UtilKeybinding, ConfigKeybindings} from './splited/fvtt/art/art-browser.js';",
    ],
    isAllowExternalized: true,
  },
  {
    id: 'artBrowserFvtt',
    label: 'ArtBrowserFvtt',
    originNeedle: 'class ArtBrowserFvtt extends ArtBrowser {',
    targetNeedles: [
      'class ArtBrowserFvtt extends ArtBrowser {',
      "import {ArtBrowserBackendClient, ArtBrowserFvtt, ArtBrowserApp, ConfigGameSettingsStub, UtilKeybinding, ConfigKeybindings} from './splited/fvtt/art/art-browser.js';",
    ],
    isAllowExternalized: true,
  },
  {
    id: 'artBrowserApp',
    label: 'ArtBrowserApp',
    originNeedle: 'class ArtBrowserApp extends HandlebarsApplicationMixin$n(ApplicationV2$n) {',
    targetNeedles: [
      'class ArtBrowserApp extends HandlebarsApplicationMixin$n(ApplicationV2$n) {',
      "import {ArtBrowserBackendClient, ArtBrowserFvtt, ArtBrowserApp, ConfigGameSettingsStub, UtilKeybinding, ConfigKeybindings} from './splited/fvtt/art/art-browser.js';",
    ],
    isAllowExternalized: true,
  },
  {
    id: 'utilHandlebars',
    label: 'UtilHandlebars',
    originNeedle: 'class UtilHandlebars {',
    targetNeedles: ['class UtilHandlebars {'],
  },
  {
    id: 'dataPrimerBase',
    label: 'DataPrimerBase',
    originNeedle: 'class DataPrimerBase {',
    targetNeedles: [
      'class DataPrimerBase {',
      "import {DataPrimerBase, LinkedEntityLoader, DataPrimerFauxFeatureClassSubclassBase, DataPrimerFauxFeaturesGeneric, DataPrimerFauxFeaturesBase, DataPrimerConsts, _DataPrimerFauxOptionalfeaturesUtils, DataPrimerFauxFeatureClassSubclassOptionalfeature, DataPrimerFauxOptionalfeaturesGeneric, DataPrimerFauxOptionalfeatures, ThreeDiTokenAdapterBase, ThreeDiTokenAdapterCreature, DataPrimerActor, DataPrimerCreature, ThreeDiTokenAdapterVehicle, DataPrimerVehicle, DataConverterFeature, CompendiumCacheKeyProviderClassSubclassFeature, UtilEntityClassSubclassFeature, SideDataInterfaceClassSubclassFeature, ImageFetcherClassSubclassFeature, UtilDataConverter, UtilProficiencyBonus, UtilDamageTypes} from './splited/fvtt/data-primer/data-primer-base.js';",
    ],
    isAllowExternalized: true,
  },
  {
    id: 'utilActors',
    label: 'UtilActors',
    originNeedle: 'class UtilActors {',
    targetNeedles: [
      'class UtilActors {',
      "import {UtilActors, UtilActorsDamageResImmVulnConditionImm, SpellPsiPointsItemBuilder, SpellPointsItemBuilder, PsiPointsItemBuilder, IntegrationDdbImporter, Charactermancer_Class_Util, UtilCompendium, UtilAdvancementsBackingCompendium, UtilAdvancements, UtilAdvancementsEntry, UtilItems, DocumentBuilderItemBase, UtilActivityBuilderSpell, UtilActivityBuilderPsionic, DamageBlocksCategorized, IdProviderActivities, ManagerActivityBuildersBase, DiceParseInfoBase, DiceParseInfo, DiceParseInfoMulti, DiceTagParserChunkInfo, DiceTagParserBase, DiceTagParserPlayer, ExpressionTransformerStub, ExpressionTransformerPlayer, ExpressionTransformerNonPlayer, DamageBlockCategorizerPlayer, ManagerActivityBuildersPlayer, ActivityBuilderBase, ActivityBuilderPlayerBase, ActivityBuilderPlayerSave, ActivityBuilderPlayerAttack, ActivityBuilderPlayerHeal, ActivityBuilderGenericDamage, ActivityBuilderSpellBase, ActivityBuilderPlayerUtility, ActivityBuilderGenericUtility, CompositeMutatorActivationCreature, CompositeMutatorActivationPlayer, CompositeMutatorActivationVehicle, ActivityBuilderGenericHeal, UtilActivityBuilder, CompositeMutatorCheckPlayer, CompositeMutatorCheckSpell, CompositeMutatorCheckNonPlayer, ActivityBuilderGenericCheck, CompositeMutatorGenericRangePlayer, DocumentBuilderItemPlayer, UtilActivityBuilderConsumptionTargets, SideDataInterfaceClass, ImageFetcherClass, UtilAdvice} from './splited/fvtt/actor/util-actors.js';",
    ],
    isAllowExternalized: true,
  },
  {
    id: 'dataConverterClassFeature',
    label: 'DataConverterClassSubclassFeature',
    originNeedle: 'class DataConverterClassSubclassFeature extends DataConverterFeature {',
    targetNeedles: [
      'class DataConverterClassSubclassFeature extends DataConverterFeature {',
      "import {DataConverterClassSubclassFeature, DataPrimerClass, DataPrimerFeature, DataPrimerClassSubclassFeature, SideDataInterfaceFeat, ImageFetcherFeat, DataConverterFeat, DataPrimerFeat, SideDataInterfaceOptionalfeature, CompendiumCacheKeyProviderOptionalfeature, UtilEntityOptionalfeature, ImageFetcherOptionalfeature, DataConverterOptionalfeature, DataPrimerOptionalfeature, DataPrimerSpell} from './splited/fvtt/data-converter/data-converter-class-feature.js';",
    ],
    isAllowExternalized: true,
  },
];

function getLineNumber(content, needle) {
  const index = content.indexOf(needle);
  if (index === -1) return null;
  return content.slice(0, index).split('\n').length;
}

function getTargetMatch(content, needles) {
  for (const needle of needles) {
    const lineNumber = getLineNumber(content, needle);
    if (lineNumber != null) return {needle, lineNumber};
  }

  return null;
}

function main() {
  const originContent = fs.readFileSync(originBundlePath, 'utf8');
  const targetContent = fs.readFileSync(targetBundlePath, 'utf8');

  const rows = ANCHORS.map(anchor => ({
    ...anchor,
    originLineNumber: getLineNumber(originContent, anchor.originNeedle),
    targetMatch: getTargetMatch(targetContent, anchor.targetNeedles),
  }));

  const missingInOrigin = rows.filter(row => row.originLineNumber == null);
  const missingInTarget = rows.filter(row => row.targetMatch == null);

  if (missingInOrigin.length || missingInTarget.length) {
    if (missingInOrigin.length) {
      console.error('origin Bundle.js 缺少锚点:');
      missingInOrigin.forEach(row => console.error(`- ${row.originNeedle}`));
    }

    if (missingInTarget.length) {
      console.error('target Bundle.js 缺少锚点:');
      missingInTarget.forEach(row => console.error(`- ${row.label}`));
    }

    process.exit(1);
  }

  const originOrder = [...rows]
    .filter(row => !(row.isAllowExternalized && row.targetMatch.needle.startsWith('import ')))
    .sort((a, b) => a.originLineNumber - b.originLineNumber)
    .map(row => row.id);

  const targetOrder = [...rows]
    .filter(row => !(row.isAllowExternalized && row.targetMatch.needle.startsWith('import ')))
    .sort((a, b) => a.targetMatch.lineNumber - b.targetMatch.lineNumber)
    .map(row => row.id);

  if (originOrder.join('\n') !== targetOrder.join('\n')) {
    console.error('Bundle.js 锚点顺序不一致。');
    console.error('\norigin 顺序:');
    rows
      .slice()
      .sort((a, b) => a.originLineNumber - b.originLineNumber)
      .forEach(row => console.error(`${row.originLineNumber}:${row.label}`));
    console.error('\ntarget 顺序:');
    rows
      .slice()
      .sort((a, b) => a.targetMatch.lineNumber - b.targetMatch.lineNumber)
      .forEach(row => console.error(`${row.targetMatch.lineNumber}:${row.label} <- ${row.targetMatch.needle}`));
    process.exit(1);
  }

  console.log('Bundle.js 锚点顺序一致。');
  rows
    .slice()
    .filter(row => !(row.isAllowExternalized && row.targetMatch.needle.startsWith('import ')))
    .sort((a, b) => a.targetMatch.lineNumber - b.targetMatch.lineNumber)
    .forEach(row => console.log(`${row.targetMatch.lineNumber}:${row.label} <- ${row.targetMatch.needle}`));

  const externalizedRows = rows.filter(row => row.isAllowExternalized && row.targetMatch.needle.startsWith('import '));
  if (externalizedRows.length) {
    console.log('\n以下锚点已 externalize 为 import，未参与顺序比较:');
    externalizedRows.forEach(row => console.log(`${row.targetMatch.lineNumber}:${row.label} <- ${row.targetMatch.needle}`));
  }
}

main();
