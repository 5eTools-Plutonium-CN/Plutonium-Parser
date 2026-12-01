# Plutonium模组汉化生成器

## 一、简介
本项目用于将Plutonium模组（以下简称“Plu”）进行汉化处理，生成适用于中文用户的版本。通过解析Plutonium模组的源代码，替换其中的文本内容并修改脚本源码，实现汉化效果。

汉化步骤：
1. 下载最新的Plu模组。`node scripts/update_plutonium.js`
2. 将模组中的`js/Bundle.js`文件逆向未可读性更好的JS文件：`node split-script.js`
3. 替换`js/Bundle.js`文件中的文本内容为中文。


### 为什么需要汉化生成器？

因为Plu模组本身闭源，且未支持i18n国际化，所以直接修改模组的js有两方面困难：
1. JS脚本被打包为一个文件`js/Bundle.js`，可读性非常差。
2. Plu模组更新后，很难直接应用更新的内容到直接汉化好的模组中，几乎无法更新。
因此，本项目通过逆向`js/Bundle.js`文件，将其拆分为多个可读性更好的JS文件，并根据配置文件通过AST定位到相关的文本或代码块，从而实现汉化效果。

## 二、 如何参与本项目
欢迎任何有兴趣的开发者或编辑参与本项目！您可以通过以下方式贡献：
1. 开发者：帮助翻译Plu框架文本及修复BUG，请按照第四节中的配置文件说明，编写相关的配置文件，直接提交PR即可。
2. 编辑：帮助翻译5eTools项目及Plu中的文本内容。您可以参与到*[5etools中文站](https://5e.kiwee.top/)*、*Plutonium中文模组*（本项目）与*[DND 中文Wiki](https://dnd.huijiwiki.com/)*合作的**共项**目中，帮助翻译和校对汉化内容。请联系：Kiwee

## 三、功能模块介绍

### 下载最新的Plu模组
```
node scripts/update_plutonium.js
```
此脚本将会下载最新的Plu模组到`plutonium_origin`目录下。

### 逆向Plu模组的JS脚本
```
node split-script.js
```
此脚本将会逆向`plutonium_origin/js/Bundle.js`文件，将其拆分为多个可读性更好的JS文件，并保存到`output`目录下。

拆分后的JS脚本命名，会按照`patch/index.json`文件中的配置进行命名。详见**第四节**。

拆分后的脚本大部分可在5eTools项目中找到几乎完全相同的，因此拆分后的脚本名也与5eTools项目中的脚本名保持一致。

### 替换文本内容为中文

```
node scripts/ast-patcher.js
```
此脚本将会根据`patch`目录下的配置，替换`plutonium_origin/js/Bundle.js`为中文，并写入到`plutonium/js/Bundle_zh.js`文件中。

## 四、patch目录配置文件说明

### 保留 `splited` 中的手工修改

`plutonium-cn/js/splited/` 是由上游 `Bundle.js` 生成的目录。直接编辑其中的文件会在下次运行 `node scripts/build-bundle.js` 时被覆盖。

需要长期保留的局部修改请登记在 `patch/manual-patches.json`。构建流程会在拆分后、合并前运行 `scripts/apply-manual-patches.js`，按目标文件和原文内容应用替换。例如：

```json
{
  "patches": [
    {
      "file": "fvtt/app/changelog-bugreport.js",
      "replacements": [
        {
          "id": "translate-report-heading",
          "search": "**Support Request**",
          "replace": "**支持请求**"
        }
      ]
    }
  ]
}
```

`file` 路径相对于 `plutonium-cn/js/splited/`。`search` 和 `replace` 可以是多行字符串；JSON 中的换行需写作 `\n`。默认要求原文恰好匹配一次，也可以通过 `expectedMatches` 指定匹配次数。原文找不到、出现次数不符或目标文件缺失时，构建会失败并提示更新补丁。重复运行补丁脚本时，已替换的内容会被识别并跳过。

较大的代码修改可以改用 unified diff 文件：在对应补丁项中设置 `diffFile`，其路径相对于 `patch/`。构建通过 `git apply` 应用 diff；如果上游代码变化导致补丁无法应用，构建会失败。已应用的 diff 可重复识别并跳过。

手工编辑生成的 FVTT 分块后，可以自动登记新差异：

```bash
node scripts/generate-manual-patches.js fvtt/charactermancer/charactermancer-additionalspells.js
```

不提供文件路径时，会扫描 manifest 中所有已生成的 FVTT 分块。脚本会以当前上游代码加上已登记补丁作为基线，将新差异保存到 `patch/manual/generated/`，并追加到 `manual-patches.json`。登记后会从干净的上游分块重放全部补丁，并与手动文件逐字节比较；验证失败会报错并移除刚生成的 diff。请在运行 `split-script.js` 或 `build-bundle.js` 之前生成补丁，因为拆分会覆盖手工编辑的分块。新补丁使用 `diffFiles` 列表，多个批次按顺序应用。

也可以单独运行 `node scripts/apply-manual-patches.js`，但必须先运行拆分脚本。这个机制目前只作用于 `splited` 目录；`split-script.js` 还会覆盖 `plutonium-cn/js/5et/` 中从 5etools 镜像复制的文件。

### 配置入口：index.json
`patch/index.json`文件用于配置拆分后的JS脚本的命名规则。其结构如下：
```json
{
  "infos": [
    {
    
        "firstLine": "globalThis.Parser = {};",
        "scriptName": "parser.js",
        "patch": "parser.json"
    },
    ......
  ]
}
```
- **firstLine**：JS脚本的第一行代码（除"use strict";和空行外），用于在匹配该脚本。
- **scriptName**：拆分后的JS脚本文件名。拆分后的脚本大部分可在5eTools项目中找到几乎完全相同的，因此拆分后的脚本名也与5eTools项目中的脚本名保持一致。
- **patch**：该JS脚本的汉化配置文件路径。例如`parser.json`在`patch/parser.json`。

### 汉化配置
除`patch/index.json`外，每个JS脚本的汉化配置文件结构如下：
```json
{
    "translations": [
      {
        "original": "5e.tools",
        "context": "ConfigConsts.LOC_HOSTNAME_CANCER",
        "replacement": "5e.kiwee.top"
      },
      {
        "type": "template",
        "quasis": ["https://5e.tools/", ""],
        "replacementPattern": "https://5e.kiwee.top/${expr0}"
      }
    ],
    "modifications": [
        {
        "target": {
            "name": "pSerialAwaitMap",
            "params": [
            "additionType",
            "additionMeta"
            ],
            "bodyStart": "switch (additionType) {"
        },
        "replacement": "async ([additionType, additionMeta]) => {\n  switch (additionType) {\n    case \"innate\":\n    case \"known\":\n    case \"prepared\":\n    case \"expanded\": {\n      cpy[additionType] = await this._pGetMigratedBlock_pGetMigratedAdditionMeta({additionMeta});\n      break;\n    }\n\n    case \"name\":\n    case \"ENG_name\":\n    case \"ability\":\n    case \"resourceName\": break;\n\n    default: throw new Error(`Unhandled spell addition type \"${additionType}\"`);\n  }\n}"
        }
    ]
    
  }
```

#### 1. **translations**：文本翻译配置。
翻译包含两种方式进行配置：一种简单模式，直接替换原始文本内容；另一种高级模式，通过更多的配置项实现更灵活的翻译。
- 简单模式翻译配置：
  - **original**：原始文本内容。
  - **context**：被翻译的文本value在`Bundle.js`中的key。例子中的表示替换`ConfigConsts.LOC_HOSTNAME_CANCER = "5e.tools";`为`ConfigConsts.LOC_HOSTNAME_CANCER = "5e.kiwee.top";`。（**注意**：目前此参数在某些情况下会失效，即替换了所有为`"5e.tools"`的文本，而不仅仅是`ConfigConsts.LOC_HOSTNAME_CANCER`。这将在未来修复。）
  - **replacement**：替换后的中文文本内容。

- 高级模式翻译配置：【此模式为实验性质，暂不建议使用，后续可能会有较大变化】
  - **type**：翻译类型，可选值为`template`（模板翻译：为了解决js脚本中的模板字符串翻译问题）。
  - **quasis**：模板字符串被模版切分后得到的数组。例如`xiaoming ate ${num} apples.`被切分后为`["xiaoming ate ", " apples."]`。
  - **replacementPattern**：模板翻译的替换文本内容，使用`${expr0}`等占位符表示原始文本中的第0个变量。

- 2. **modifications**：脚本修改配置。
直接修改相关的js脚本中的函数或方法体。
- **target**：目标函数或方法的配置。
    - **name**：函数或方法名。
    - **params**：函数或方法的参数数组。
    - **bodyStart**：函数或方法体的起始代码，用于匹配目标函数或方法。
- **replacement**：替换后的函数或方法体代码。【注意：需要完整的函数体，包括函数头、函数体、返回语句等。】
