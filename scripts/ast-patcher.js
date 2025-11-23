// 修改1: 用@babel/generator替换escodegen
const parser = require('@babel/parser');
const traverse = require('@babel/traverse').default;
const generate = require('@babel/generator').default; // 使用Babel的生成器
const fs = require('fs-extra');
const path = require('path');

// 获取项目根目录
const PROJECT_ROOT = path.resolve(__dirname, '..');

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
// 修改applyTranslations函数，添加对TemplateLiteral节点的支持
// 修改applyTranslations函数，支持更通用的JSON配置
function applyTranslations(fileAst, translations) {
  if (!fileAst || typeof fileAst !== 'object' || !fileAst.program) {
    throw new Error('无效的AST对象，缺少Program节点');
  }
  
  // 直接传递完整的AST对象给traverse
  traverse(fileAst, {
    // 处理普通字符串
    Literal(path) {
      const node = path.node;
      if (typeof node.value === 'string') {
        const match = translations.find(rule => {
          // 支持type字段，如果指定为'literal'则匹配，或者没有指定type
          if (rule.type && rule.type !== 'literal') return false;
          
          if (node.value !== rule.original) return false;
          if (rule.context) {
            const { function: targetFunc } = parseContext(rule.context);
            if (targetFunc) {
              const currentFuncName = getParentFunctionName(path);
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
    },
    
    // 处理模板字符串，支持更通用的配置
    TemplateLiteral(path) {
      const node = path.node;
      
      // 查找匹配的模板字符串替换规则
      const match = translations.find(rule => {
        // 检查是否为模板字符串类型的规则，必须明确指定type是template
        if (!rule.type || rule.type !== 'template') return false;
        
        // 高级模板匹配：检查quasis数量和内容
        if (rule.quasis && Array.isArray(rule.quasis)) {
          if (node.quasis.length !== rule.quasis.length) return false;
          
          // 检查每个quasi是否匹配
          for (let i = 0; i < rule.quasis.length; i++) {
            if (rule.quasis[i] !== node.quasis[i].value.raw) {
              return false;
            }
          }
          return true;
        }
        
        return false;
      });
      
      if (match && match.replacementPattern) {
          // 高级替换模式，使用replacementPattern构建新的模板字符串
          let newTemplate = match.replacementPattern;
          
          // 构建新的模板字符串代码
          let templateCode = '`';
          let expressionIndex = 0;
          
          // 解析替换模式，替换特殊标记
          for (let i = 0; i < newTemplate.length; i++) {
            if (newTemplate.startsWith('${expr', i)) {
              // 查找表达式标记的结束位置
              const endPos = newTemplate.indexOf('}', i);
              if (endPos !== -1) {
                // 提取表达式索引
                const exprIndexMatch = newTemplate.substring(i + 6, endPos).match(/^(\d+)/);
                const exprIndex = exprIndexMatch ? parseInt(exprIndexMatch[1]) : expressionIndex;
                
                // 确保表达式索引有效
                if (exprIndex >= 0 && exprIndex < node.expressions.length) {
                  // 保留原始表达式
                  templateCode += '${' + `spl[spl.length - ${exprIndex + 1}]` + '}';
                  expressionIndex = exprIndex + 1;
                }
                i = endPos;
              } else {
                templateCode += newTemplate[i];
              }
            } else {
              templateCode += newTemplate[i];
            }
          }
          templateCode += '`';
          
          // 创建新的模板字符串节点
          const newNode = parser.parseExpression(templateCode);
          path.replaceWith(newNode);
        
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
    // 处理独立函数声明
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
    },
    
    // 添加对函数调用表达式的处理，支持对象方法调用（如Object.entries(cpy).pSerialAwaitMap()）
    CallExpression(path) {
      const node = path.node;
      
      // 获取函数名，无论是普通函数调用还是对象方法调用
      let functionName = null;
      
      // 处理对象方法调用（MemberExpression）
      if (node.callee.type === 'MemberExpression' && node.callee.property.type === 'Identifier') {
        functionName = node.callee.property.name;
      }
      // 处理普通函数调用（Identifier）
      else if (node.callee.type === 'Identifier') {
        functionName = node.callee.name;
      }
      
      if (functionName) {
        // 查找匹配的修改规则
        const match = modifications.find(rule => {
          if (functionName !== rule.target.name) return false;
          
          // 检查是否有异步函数参数
          if (node.arguments.length > 0) {
            const firstArg = node.arguments[0];
            // 检查是否是async箭头函数表达式
            if (firstArg.type === 'ArrowFunctionExpression' && firstArg.async) {
              // 检查函数体起始内容是否匹配
              if (rule.target.bodyStart) {
                const bodyStartCode = getFunctionBodyStart(firstArg, 2);
                // console.log(bodyStartCode)

                return bodyStartCode.includes(rule.target.bodyStart);
              }
              return true;
            }
          }
          return false;
        });
        
        if (match) {
          try {
            // 解析替换代码
            const modifiedFileAst = parser.parse(match.replacement, {
              sourceType: 'script',
              plugins: ['es3-member-expression-literals', 'es3-property-literals']
            });
            
            // 找到替换后的函数调用
            const modifiedCallExpr = modifiedFileAst.program.body[0].expression;
            // console.log(modifiedCallExpr)
            if (modifiedCallExpr) {
              // 替换原函数调用
              node.arguments[0] = modifiedCallExpr;
            }
          } catch (err) {
            console.error('魔改代码解析失败：', err);
          }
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
  // Check if funcNode and funcNode.body exist
  if (!funcNode || !funcNode.body) {
    return '';
  }
  
  // Get the body nodes based on node type
  let bodyNodes = [];
  
  // For regular functions and arrow functions with block bodies (using { ... })
  if (funcNode.body.type === 'BlockStatement' && funcNode.body.body) {
    bodyNodes = funcNode.body.body.slice(0, lineCount);
  }
  // For arrow functions with concise bodies (without { ... })
  else if (funcNode.body.type !== 'BlockStatement') {
    // In this case, there's only one expression as the body
    bodyNodes = [funcNode.body];
  }
  
  // Generate code for each body node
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
  const patchIndexPath = path.join(PROJECT_ROOT, 'patch', 'index.json');
  const patchIndex = await fs.readJson(patchIndexPath);
  const { infos } = patchIndex;
  for (const info of infos) {
    const { firstLine, scriptName, patch: patchFileName } = info;
    const patchPath = path.join(PROJECT_ROOT, 'patch', patchFileName);
    const sourcePath = path.join(PROJECT_ROOT, 'output', scriptName);
    const outputPath = path.join(PROJECT_ROOT, 'output', `modified_${scriptName}`);
    
    if (firstLine) {
      console.log(`处理文件: ${scriptName}`);
    }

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
  const patchIndexPath = path.join(PROJECT_ROOT, 'patch', 'index.json');
  const patchIndex = await fs.readJson(patchIndexPath);
  const { infos } = patchIndex;
  const sourcePath = path.join(PROJECT_ROOT, 'plutonium_origin', 'js', 'Bundle.js');
  const outputPath = path.join(PROJECT_ROOT, 'plutonium', 'js', 'Bundle.js');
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
    const patchPath = path.join(PROJECT_ROOT, 'patch', patchFileName);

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
  console.log(`修改完成！输出路径： ${outputPath}`);
}
// 主函数
async function main(mode = 'bundle') {
  if (mode === 'bundle') {
    await parseBundleJs();
  } else if (mode === 'splited') {
    await parseSplitedFile();
  }
}

// 导出main函数供外部使用
module.exports = { main };

// 默认调用main函数，使用bundle模式
main();