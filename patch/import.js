import './5et/locale.js'
import './5et/parser.js'
import './5et/utils.js'
import './5et/utils-changelog.js'
import './5et/utils-dataloader.js'
import './5et/utils-brew.js'
import './5et/utils-config.js'
import './5et/shim-esmodules.js'
import './5et/render.js'
import './5et/render-dice.js'
import './5et/render-markdown.js'
import './5et/utils-ui.js'
import './5et/filter.js'
import './5et/filter-common.js'
import './5et/filter-backgrounds.js'
import './5et/filter-classes.js'
import {ModalFilterClasses, PageFilterClassesRaw} from './5et/filter-classes-raw.js'
import './5et/filter-feats.js'
import './5et/filter-races.js'
import './5et/filter-spells.js'
import './5et/filter-items.js'
import './5et/filter-bestiary.js'
import './5et/filter-vehicles.js'
import './5et/filter-charcreationoptions.js'
import './5et/filter-conditionsdiseases.js'
import './5et/filter-cultsboons.js'
import './5et/filter-decks.js'
import './5et/filter-deities.js'
import './5et/filter-bastions.js'
import './5et/filter-trapshazards.js'
import './5et/filter-languages.js'
import './5et/filter-objects.js'
import './5et/filter-psionics.js'
import './5et/filter-recipes.js'
import './5et/filter-variantrules.js'
import './5et/filter-rewards.js'
import './5et/filter-tables.js'
import './5et/filter-actions.js'
import './5et/filter-optionalfeatures.js'
import './5et/blocklist-ui.js'
import './5et/list2.js'
import './5et/hist.js'
import {UtilsBlocklist} from './5et/utils-blocklist/utils-blocklist.js'
import {SITE_STYLE__CLASSIC,SITE_STYLE__ONE} from "./5et/consts.js";
import {EVNT_VALCHANGE, PILL_STATE__NO} from "./5et/filter/filter-constants.js";
import {BrewDocContentMigrator} from "./5et/utils-brew/utils-brew-content-migrator.js";
import {UtilsAdditionalSpells} from './5et/utils/utils-additionalspells.js'
import {UtilsFoundryItem } from './5et/foundry/foundry-utils.js'

// lootgen
// import {
// 	LOOT_TABLES_TYPE__DMG_MAGIC_ITEMS,
// 	LOOT_TABLES_TYPE__XDMG_THEMES,
// 	LOOT_TABLES_TYPE__XGE_FAUX,
// } from ".5et/lootgen/lootgen-const.js";

// import { LootGenUtils } from './5et/lootgen/lootgen-utils.js';
import { LootGenRender } from './5et/lootgen/lootgen-render.js';
import {
	LootGenOutput,
	LootGenOutputGemsArtObjects,
	LootGenOutputDragonMundaneItems,
	LootGenOutputMagicItems,
} from './5et/lootgen/lootgen-output.js';
// import { LootgenStateManager } from './5et/lootgen/lootgen-state.js'
// import { LootGenMagicItem, LootGenMagicItemTable } from './5et/lootgen/lootgen-magicitem.js'
// // import { LootGenGeneratorBase } from './5et/lootgen/lootgen-generator-base.js'
// import { LootGenGeneratorFindTreasure, LootGenGeneratorFindTreasure24 } from './5et/lootgen/lootgen-generator-findtreasure.js'

import { LootGenUi } from './5et/lootgen/lootgen-ui.js';

// fvtt.js
import {Const} from '../art-js/Const.js'
import {StorageUtil} from '../art-js/Util.js'
import {DownloadHelper} from '../art-js/DownloadHelper.js'
import {ArtBrowser} from '../art-js/ArtBrowser.js'
import '../shared/SharedConsts.js'
import {SharedUtilVersions} from '../shared/SharedUtilVersions.js'
import {VetoolsConfig} from "./5et/utils-config/utils-config-config.js";
