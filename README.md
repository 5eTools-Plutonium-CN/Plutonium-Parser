# Plutonium 中文版构建项目

本项目维护 Plutonium Foundry VTT 模组的中文版本。上游主要代码集中在 `js/Bundle.js`，项目按锚点将其中的 FVTT 代码拆成可读文件，保存汉化和兼容性修改，再重建 Bundle。

## 构建流程

需要 Node.js、npm、Git 和 `diff` 命令。更新上游压缩包还需要系统的 `unzip` 命令。

```bash
npm install
node scripts/update_plutonium.js
node scripts/build-bundle.js
bash build.sh
```

流程说明：

1. `update_plutonium.js` 下载上游模组到 `plutonium_origin/`。
2. `split-script.js` 从 `plutonium_origin/js/Bundle.js` 拆出 FVTT 分块，写入 `plutonium-cn/js/splited/`；同时把 5etools 镜像复制到 `plutonium-cn/js/5et/`，并更新 `patch/manifest.json`。
3. `check-manual-patches.js` 在临时副本中全量检查补丁；存在失效项时列出全部文件和原因并停止构建。
4. `apply-manual-patches.js` 按 `patch/manual-patches.json` 重放保存的手工修改。
5. `merge-bundle-inline-fvtt.js` 按 manifest 顺序生成 `plutonium-cn/js/Bundle.js`，然后检查锚点顺序和 JavaScript 语法。
6. `build.sh` 将 `plutonium-cn/` 打包到 `dist/`。它当前按 Foundry v14 命名产物。

## 发布 GitHub Release

先准备包含目标仓库的本地 clone（默认路径为 `Plutonium-CN-Next/`），并安装、登录 GitHub CLI（`gh auth login`）。发布命令会重新运行 `build.sh`，按 `plutonium-cn/module.json` 的 `version` 查找 CHANGELOG 版本段，向目标仓库复制 `module.json` 并以版本号提交、推送，然后创建同名 GitHub Release，上传 `dist/` 中的编译 JSON、ZIP 和这份 `module.json`。版本为 `x.y.z.cn.1` 时，Release notes 也会附上 `x.y.z` 的更新段。

```bash
npm run publish-release
```

目标仓库不在默认位置时，可设置 `PLUTONIUM_RELEASE_REPO=/path/to/Plutonium-CN-Next`。脚本只提交目标仓库里的 `module.json`，保留其他已有修改；若 CHANGELOG 尚未更名，暂时兼容读取旧文件名 `CHAGELOG.md`。

`build-bundle.js` 会依次执行第 2 至第 4 步。每次拆分会清空并重建 `plutonium-cn/js/splited/`；不要把那里当作唯一的修改存档。

> `split-script.js` 当前从 `/data/5etools-mirror-2.github.io/js` 复制 5etools 脚本。运行构建前需确保该目录存在；本地修改该镜像副本也会在下次拆分时被覆盖。

## 修改和汉化

- `plutonium-cn/js/5et/`：5etools 脚本及其汉化。
- `plutonium-cn/js/splited/fvtt/`：从 Plutonium Bundle 拆出的 FVTT 代码。
- `patch/index.json`：拆分锚点和 Bundle 重写规则。数组顺序应与上游 Bundle 中锚点的出现顺序一致；`split-script.js` 会检查顺序。
- `patch/manual-patches.json`：保存对生成的 `splited` 文件所做的文本替换和 diff 补丁。
- `patch/manifest.json`：由拆分脚本生成的清单，记录分块的顺序和文件名；不要手动维护。

### 保存 `splited` 中的手工修改

手动编辑某个生成文件后，**必须在下次运行 `split-script.js` 或 `build-bundle.js` 之前**登记修改。例如：

```bash
node scripts/generate-manual-patches.js fvtt/charactermancer/charactermancer-additionalspells.js
```

路径相对于 `plutonium-cn/js/splited/`。不提供路径时，脚本会扫描 manifest 中所有 FVTT 分块。它会将新差异保存到 `patch/manual/generated/`，追加到 `manual-patches.json`，再从上游基线重放全部补丁并与手动文件比较；重放不一致时会报错。

### 更新上游后的补丁修复

上游改动可能让精确文本替换或 diff 上下文失效。构建会先全量预检所有补丁，列出全部失败项；预检在临时副本中运行，不会修改拆分文件。可单独运行：

```bash
node scripts/check-manual-patches.js
```

处理方式：

- **文本替换失效**：根据新上游代码更新 `manual-patches.json` 中该规则的 `search`，并保留期望的 `replace`；然后运行 `node scripts/build-bundle.js`。
- **diff 失效**：先在新拆分文件中移植旧修改，并人工检查/解决冲突。可用 `git apply --reject --directory=plutonium-cn/js/splited patch/对应补丁.diff` 应用能够匹配的 hunk；未匹配部分会写入 `.rej` 文件供手动合并。确认当前拆分文件已包含需要保留的全部修改后，再刷新该文件的补丁：

  ```bash
  node scripts/generate-manual-patches.js --refresh fvtt/对应路径/文件.js
  ```

`--refresh` 会以当前上游基线（以及文本替换规则）为起点，为已手工合并的文件重新生成 diff，并替换该文件旧的 diff 引用。**运行前必须先完成手动合并**；脚本不会猜测冲突处应保留哪一边。刷新成功后运行 `node scripts/build-bundle.js` 验证完整构建。

`manual-patches.json` 支持两种修改：

- `replacements`：精确的 `search` / `replace` 文本替换。默认要求原文只匹配一次；上游文本变化或匹配次数不符时构建会失败。
- `diffFile` 或 `diffFiles`：相对于 `patch/` 的 unified diff 文件。需要 Git；多个 diff 按配置顺序应用。

也可以单独运行 `node scripts/apply-manual-patches.js`，但目标分块必须已经生成。

## 检查脚本

`build-bundle.js` 会执行 Bundle 顺序检查和 `node --check` 语法检查。还可以按需运行：

```bash
node scripts/check-splited-cycles.js
node scripts/check-splited-exports.js
node scripts/check-splited-missing-imports.js
node scripts/check-bundle-runtime-deps.js
node scripts/check-bundle-runtime-smoke.js
```

这些脚本检查模块依赖、导入导出、循环引用和有限的运行时初始化情况；它们不能代替在 Foundry VTT 中安装模组后的实际功能检查。

## 参与贡献

开发者可维护拆分规则和手工补丁；翻译者可协助校对 5etools 与 Plutonium 文本。项目与 [5etools 中文站](https://5e.kiwee.top/) 及 [DND 中文 Wiki](https://dnd.huijiwiki.com/) 有翻译协作。
