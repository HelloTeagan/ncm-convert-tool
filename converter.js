const fs = require('fs');
const path = require('path');
const ffmpeg = require('fluent-ffmpeg');
const ffmpegStatic = require('ffmpeg-static');

// 设置ffmpeg路径
ffmpeg.setFfmpegPath(ffmpegStatic);

/**
 * 检查是否为有效的NCM文件
 * @param {Buffer} buffer - 文件内容缓冲区
 * @returns {boolean} - 是否为NCM文件
 */
function isValidNCMFile(buffer) {
    // NCM文件头特征: 'CTENFDAM' 或 'CTENFDAO'
    const header1 = buffer.slice(0, 8);
    const headerStr = header1.toString();
    return headerStr.startsWith('CTENFDAM') || headerStr.startsWith('CTENFDAO');
}

/**
 * 提取NCM文件中的音频数据
 * @param {string} inputPath - 输入NCM文件路径
 * @returns {Buffer} - 提取的音频数据
 */
function extractAudioData(inputPath) {
    const fileBuffer = fs.readFileSync(inputPath);
    
    // 检查NCM文件头
    if (!isValidNCMFile(fileBuffer)) {
        throw new Error('Invalid NCM file format');
    }

    // NCM文件结构解析
    // 前8字节是头部标识
    // 接下来的数据包含一些元数据和加密的音频数据
    
    // 解析文件大小（通常在第12-15字节）
    const fileSize = fileBuffer.readUInt32BE(12);
    
    // 读取图片数据大小（在第16-19字节）
    const imageDataSize = fileBuffer.readUInt32BE(16);
    
    // 计算音频数据起始位置
    let audioStartPos = 20; // 跳过前20个字节的头部信息
    
    // 如果有图片数据，则跳过图片数据
    if (imageDataSize > 0) {
        audioStartPos += imageDataSize;
    }
    
    // 提取音频数据部分
    const audioData = fileBuffer.slice(audioStartPos);
    
    // 创建临时文件用于后续处理
    const tempFilePath = path.join(path.dirname(inputPath), 'temp_audio_data');
    fs.writeFileSync(tempFilePath, audioData);
    
    return tempFilePath;
}

/**
 * 将NCM文件转换为指定格式
 * @param {string} inputPath - 输入NCM文件路径
 * @param {string} outputPath - 输出文件路径
 * @param {string} format - 输出格式 ('mp3' 或 'flac')
 */
function convertNCMFile(inputPath, outputPath, format) {
    return new Promise((resolve, reject) => {
        console.log(`开始转换: ${inputPath}`);
        
        try {
            // 提取音频数据
            const tempAudioPath = extractAudioData(inputPath);
            
            // 使用ffmpeg进行格式转换
            ffmpeg(tempAudioPath)
                .toFormat(format)
                .on('start', function(commandLine) {
                    console.log('FFmpeg命令行:', commandLine);
                })
                .on('progress', function(progress) {
                    console.log(`转换进度: ${Math.round(progress.percent || 0)}%`);
                })
                .on('end', function() {
                    console.log(`转换完成: ${outputPath}`);
                    
                    // 清理临时文件
                    if (fs.existsSync(tempAudioPath)) {
                        fs.unlinkSync(tempAudioPath);
                    }
                    
                    resolve(outputPath);
                })
                .on('error', function(err) {
                    console.error('转换错误:', err.message);
                    
                    // 清理临时文件
                    if (fs.existsSync(tempAudioPath)) {
                        fs.unlinkSync(tempAudioPath);
                    }
                    
                    reject(err);
                })
                .save(outputPath);
        } catch (err) {
            console.error('处理NCM文件时出错:', err.message);
            reject(err);
        }
    });
}

/**
 * 批量转换NCM文件
 * @param {Array<string>} inputPaths - 输入NCM文件路径数组
 * @param {string} outputDir - 输出目录
 * @param {string} format - 输出格式 ('mp3' 或 'flac')
 */
async function batchConvert(inputPaths, outputDir, format) {
    const results = [];
    
    for (let i = 0; i < inputPaths.length; i++) {
        const inputPath = inputPaths[i];
        const inputName = path.basename(inputPath, '.ncm');
        const outputPath = path.join(outputDir, `${inputName}.${format}`);
        
        try {
            await convertNCMFile(inputPath, outputPath, format);
            results.push({
                inputFile: inputPath,
                outputFile: outputPath,
                status: 'success'
            });
            console.log(`成功转换: ${inputPath} -> ${outputPath}`);
        } catch (error) {
            console.error(`转换失败: ${inputPath}`, error.message);
            results.push({
                inputFile: inputPath,
                outputFile: outputPath,
                status: 'error',
                error: error.message
            });
        }
    }
    
    return results;
}

module.exports = {
    convertNCMFile,
    batchConvert,
    isValidNCMFile
};