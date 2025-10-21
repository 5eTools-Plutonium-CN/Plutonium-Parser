// 修改1: 用@babel/generator替换escodegen
const parser = require('@babel/parser');
const traverse = require('@babel/traverse').default;
const generate = require('@babel/generator').default; // 使用Babel的生成器
const fs = require('fs-extra');

// 修改2: 修改parseJsToAst函数，返回完整的AST对象
function parseJsToAst(filePath) {
  try {
    // 检查文件是否存在
    if (!fs.existsSync(filePath)) {
      throw new Error(`文件不存在: ${filePath}`);
    }
    
    const code = fs.readFileSync(filePath, 'utf8');
    // console.log('读取的代码片段：', code.slice(0, 100)); // 确认文件读取正确

    try {
      const fileAst = parser.parse(code, {
        sourceType: 'script', // UMD是非模块，用script
        plugins: [
          'jsx',
          'classProperties',
          'optionalChaining',
          'strictMode',
          'deprecatedFeatures',
          'es3-member-expression-literals', // 兼容ES3属性
          'es3-property-literals',
          'functionBind',
          'objectRestSpread'
        ]
      });

      if (!fileAst || !fileAst.program) {
        throw new Error('解析结果不包含Program节点，可能代码为空或语法异常');
      }

      // 返回完整的AST对象，而不是只返回program部分
      return fileAst;
    } catch (err) {
      console.error('解析失败：', err.message);
      console.error('错误位置：行', err.loc?.line, '列', err.loc?.column);
      throw new Error('代码解析失败，请检查语法或文件完整性');
    }
  } catch (err) {
    console.error('文件读取失败：', err.message);
    throw err;
  }
}

// 修改3: 修改applyTranslations函数，使用完整的AST对象
function applyTranslations(fileAst, translations) {
  if (!fileAst || typeof fileAst !== 'object' || !fileAst.program) {
    throw new Error('无效的AST对象，缺少Program节点');
  }
  
  // 直接传递完整的AST对象给traverse
  traverse(fileAst, {
    Literal(path) {
      const node = path.node;
      // console.log('遍历到的字符串节点：', node.value);
      if (typeof node.value === 'string') {
        const match = translations.find(rule => {
          if (node.value !== rule.original) return false;
          if (rule.context) {
            const { function: targetFunc } = parseContext(rule.context);
            if (targetFunc) {
              const currentFuncName = getParentFunctionName(path);
              console.log('当前函数名：', currentFuncName);
              if (currentFuncName !== targetFunc) return false;
            }
          }
          return true;
        });

        if (match) {
          node.value = match.replacement;
          if (node.raw) {
            node.raw = node.raw.startsWith("'") 
              ? `'${match.replacement}'` 
              : `"${match.replacement}"`;
          }
        }
      }
    }
  });
}

// 修改4: 相应地修改applyModifications函数
function applyModifications(fileAst, modifications) {
  if (!fileAst || typeof fileAst !== 'object' || !fileAst.program) {
    throw new Error('无效的AST对象，缺少Program节点');
  }
  
  traverse(fileAst, {
    FunctionDeclaration(path) {
      const node = path.node;
      const match = modifications.find(rule => {
        if (node.id?.name !== rule.target.name) return false;
        const paramNames = node.params.map(p => p.name);
        if (!arraysMatch(paramNames, rule.target.params)) return false;
        if (rule.target.bodyStart) {
          const bodyStartCode = getFunctionBodyStart(node, 2);
          if (!bodyStartCode.includes(rule.target.bodyStart)) return false;
        }
        return true;
      });

      if (match) {
        try {
          const modifiedFileAst = parser.parse(match.replacement, { 
            sourceType: 'script',
            plugins: ['es3-member-expression-literals', 'es3-property-literals']
          });
          const modifiedFuncAst = modifiedFileAst.program.body[0];
          path.replaceWith(modifiedFuncAst);
        } catch (err) {
          console.error('魔改代码解析失败：', err);
        }
      }
    }
  });
}

// 辅助函数
function parseContext(contextStr) {
  const result = {};
  const parts = contextStr.split(',');
  parts.forEach(part => {
    const [key, value] = part.trim().split(':');
    if (key && value) result[key] = value;
  });
  return result;
}

function getParentFunctionName(path) {
  let currentPath = path.parentPath;
  while (currentPath) {
    if (currentPath.isFunctionDeclaration() && currentPath.node.id) {
      return currentPath.node.id.name;
    }
    currentPath = currentPath.parentPath;
  }
  return null;
}

function arraysMatch(arr1, arr2) {
  if (arr1.length !== arr2.length) return false;
  return arr1.every((item, index) => item === arr2[index]);
}

function getFunctionBodyStart(funcNode, lineCount) {
  const bodyNodes = funcNode.body.body.slice(0, lineCount);
  // 修改5: 这里也需要使用Babel的generate
  return bodyNodes.map(node => generate(node).code).join('\n');
}

// 修改6: 调整generateJsFromAst函数使用Babel的生成器
function generateJsFromAst(fileAst, outputPath) {
  try {
    if (!fileAst || typeof fileAst !== 'object') {
      throw new Error('无效的AST对象');
    }
    
    // 检查是否有program属性
    if (!fileAst.program) {
      throw new Error('AST对象缺少program属性');
    }
    
    // Babel的generate返回一个包含code属性的对象
    const result = generate(fileAst, {
      retainLines: true,  // 保持原始行号
      comments: true,     // 保留注释
      compact: false,     // 不压缩代码
      minified: false,    // 不最小化
      sourceMaps: false   // 不生成source map
    });
    
    // 使用fs-extra.writeFileSync将代码写入到输出文件
    fs.writeFileSync(outputPath, result.code, 'utf8');
    console.log(`代码生成成功，已写入：${outputPath}`);
  } catch (err) {
    console.error('代码生成失败：', err.message);
    throw err;
  }
}

async function parseSplitedFile() {
  const patchIndexPath = './patch/index.json';
  const patchIndex = await fs.readJson(patchIndexPath);
  const { infos } = patchIndex;
  for (const info of infos) {
    const { _, scriptName, patch: patchFileName } = info;
    const patchPath = `./patch/${patchFileName}`;
    const sourcePath = `./output/${scriptName}`;
    const outputPath = `./output/modified_${scriptName}`;

  // const sourcePath = './output/part_14.js';
  // const outputPath = './modified-toolkit.js';
  // const patchPath = './patch.json';

    try {
      console.log('当前工作目录:', process.cwd());
      console.log('源文件存在:', fs.existsSync(sourcePath));
      console.log('补丁文件存在:', fs.existsSync(patchPath));
      
      const patch = await fs.readJson(patchPath);
      const fileAst = parseJsToAst(sourcePath);
      console.log('AST解析成功，开始应用补丁...');
      console.log('AST类型:', typeof fileAst);
      
      if (fileAst && typeof fileAst === 'object' && fileAst.program) {
        applyTranslations(fileAst, patch.translations || []);
        applyModifications(fileAst, patch.modifications || []);

        // 注意：如果要生成代码，也需要传递完整的AST对象
        generateJsFromAst(fileAst, outputPath);
        console.log(`修改完成！输出路径：${outputPath}`);
      } else {
        throw new Error('无效的AST对象');
      }
    } catch (err) {
      console.error('执行失败：', err.message);
    }
  }
}

async function parseBundleJs() {
  const patchIndexPath = './patch/index.json';
  const patchIndex = await fs.readJson(patchIndexPath);
  const { infos } = patchIndex;
  const sourcePath = `./plutonium_origin/js/Bundle.js`;
  const outputPath = `./plutonium/js/Bundle.js`;
  console.log('当前工作目录:', process.cwd());
  console.log('源文件存在:', fs.existsSync(sourcePath));
  const fileAst = parseJsToAst(sourcePath);
  console.log('AST解析成功，开始应用补丁...');
  console.log('AST类型:', typeof fileAst);
  if (!fileAst || typeof fileAst !== 'object' || !fileAst.program) {
    throw new Error('无效的AST对象');
  }
  for (const info of infos) {
    const { _, scriptName, patch: patchFileName } = info;
    const patchPath = `./patch/${patchFileName}`;

    try {
      console.log('补丁文件存在:', fs.existsSync(patchPath));
      
      const patch = await fs.readJson(patchPath);
      
      applyTranslations(fileAst, patch.translations || []);
      applyModifications(fileAst, patch.modifications || []);

   
    } catch (err) {
      console.error('执行失败：', err.message);
    }
  }
  
  // 注意：如果要生成代码，也需要传递完整的AST对象
  generateJsFromAst(fileAst, outputPath);
  console.log(`修改完成！输出路径：${outputPath}`);
}
// 主函数
async function main() {
  // parseBundleJs()
  parseSplitedFile()

}

main();