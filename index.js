#!/usr/bin/env node

const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { convertNCMFile, batchConvert } = require('./converter');

// 创建命令行接口
const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
});

/**
 * 显示帮助信息
 */
function showHelp() {
    console.log(`
NCM文件转换工具
=================
用法: node index.js [选项]

选项:
  -i, --input <file>      单个NCM文件输入路径
  -d, --dir <directory>   批量转换目录中的所有NCM文件
  -o, --output <path>     输出目录路径 (默认: 当前目录)
  -f, --format <format>   输出格式 (mp3|flac, 默认: mp3)
  -h, --help              显示此帮助信息

示例:
  node index.js -i song.ncm -o ./output -f mp3
  node index.js -d ./ncm_songs -o ./converted -f flac
    `);
}

/**
 * 获取CLI参数
 */
function getArgs() {
    const args = {};
    const argv = process.argv.slice(2);
    
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        
        switch (arg) {
            case '-i':
            case '--input':
                args.input = argv[++i];
                break;
            case '-d':
            case '--dir':
                args.dir = argv[++i];
                break;
            case '-o':
            case '--output':
                args.output = argv[++i];
                break;
            case '-f':
            case '--format':
                args.format = argv[++i];
                break;
            case '-h':
            case '--help':
                args.help = true;
                break;
        }
    }
    
    return args;
}

/**
 * 获取目录中所有的NCM文件
 * @param {string} dirPath - 目录路径
 * @returns {Array<string>} - NCM文件路径数组
 */
function getNCMFiles(dirPath) {
    const files = fs.readdirSync(dirPath);
    return files
        .filter(file => path.extname(file).toLowerCase() === '.ncm')
        .map(file => path.join(dirPath, file));
}

/**
 * 主函数
 */
async function main() {
    const args = getArgs();
    
    // 显示帮助信息
    if (args.help) {
        showHelp();
        return;
    }
    
    // 设置默认值
    const outputDir = args.output || './converted';
    const format = (args.format && ['mp3', 'flac'].includes(args.format.toLowerCase())) ? 
                   args.format.toLowerCase() : 'mp3';
    
    // 确保输出目录存在
    if (!fs.existsSync(outputDir)) {
        fs.mkdirSync(outputDir, { recursive: true });
        console.log(`创建输出目录: ${outputDir}`);
    }
    
    try {
        if (args.input) {
            // 单个文件转换
            if (!fs.existsSync(args.input)) {
                console.error(`错误: 输入文件不存在 - ${args.input}`);
                return;
            }
            
            if (path.extname(args.input).toLowerCase() !== '.ncm') {
                console.error(`错误: 输入文件不是NCM格式 - ${args.input}`);
                return;
            }
            
            const inputName = path.basename(args.input, '.ncm');
            const outputPath = path.join(outputDir, `${inputName}.${format}`);
            
            console.log(`正在转换单个文件...`);
            await convertNCMFile(args.input, outputPath, format);
            console.log(`转换完成: ${outputPath}`);
        }
        else if (args.dir) {
            // 批量转换
            if (!fs.existsSync(args.dir)) {
                console.error(`错误: 输入目录不存在 - ${args.dir}`);
                return;
            }
            
            const ncmFiles = getNCMFiles(args.dir);
            
            if (ncmFiles.length === 0) {
                console.log(`在目录中未找到NCM文件: ${args.dir}`);
                return;
            }
            
            console.log(`找到 ${ncmFiles.length} 个NCM文件，开始批量转换...`);
            
            const results = await batchConvert(ncmFiles, outputDir, format);
            
            // 统计结果
            const successCount = results.filter(r => r.status === 'success').length;
            const errorCount = results.filter(r => r.status === 'error').length;
            
            console.log(`\n转换完成!`);
            console.log(`成功转换: ${successCount} 个文件`);
            console.log(`转换失败: ${errorCount} 个文件`);
        }
        else {
            // 交互式模式
            console.log('NCM文件转换工具');
            console.log('=================');
            
            // 询问用户输入
            const inputPath = await new Promise(resolve => {
                rl.question('请输入NCM文件路径或包含NCM文件的目录路径: ', resolve);
            });
            
            if (!fs.existsSync(inputPath)) {
                console.error(`错误: 路径不存在 - ${inputPath}`);
                rl.close();
                return;
            }
            
            const isDirectory = fs.statSync(inputPath).isDirectory();
            const formatInput = await new Promise(resolve => {
                rl.question('请输入输出格式 (mp3/flac，默认为mp3): ', resolve);
            });
            
            const selectedFormat = (formatInput && ['mp3', 'flac'].includes(formatInput.toLowerCase())) ?
                                 formatInput.toLowerCase() : 'mp3';
            
            if (isDirectory) {
                // 目录批量转换
                const ncmFiles = getNCMFiles(inputPath);
                
                if (ncmFiles.length === 0) {
                    console.log(`在目录中未找到NCM文件: ${inputPath}`);
                    rl.close();
                    return;
                }
                
                console.log(`找到 ${ncmFiles.length} 个NCM文件，开始批量转换...`);
                
                const results = await batchConvert(ncmFiles, outputDir, selectedFormat);
                
                // 统计结果
                const successCount = results.filter(r => r.status === 'success').length;
                const errorCount = results.filter(r => r.status === 'error').length;
                
                console.log(`\n转换完成!`);
                console.log(`成功转换: ${successCount} 个文件`);
                console.log(`转换失败: ${errorCount} 个文件`);
            }
            else {
                // 单个文件转换
                if (path.extname(inputPath).toLowerCase() !== '.ncm') {
                    console.error(`错误: 文件不是NCM格式 - ${inputPath}`);
                    rl.close();
                    return;
                }
                
                const inputName = path.basename(inputPath, '.ncm');
                const outputPath = path.join(outputDir, `${inputName}.${selectedFormat}`);
                
                console.log(`正在转换文件...`);
                await convertNCMFile(inputPath, outputPath, selectedFormat);
                console.log(`转换完成: ${outputPath}`);
            }
            
            rl.close();
        }
    }
    catch (error) {
        console.error('程序执行出错:', error.message);
        rl.close();
    }
}

// 运行主程序
if (require.main === module) {
    main().catch(error => {
        console.error('程序异常终止:', error);
        process.exit(1);
    });
}

module.exports = { main };