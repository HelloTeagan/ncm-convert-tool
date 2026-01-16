const fs = require('fs');
const path = require('path');
const ffmpeg = require('fluent-ffmpeg');
const CryptoJS = require('crypto-js');
const { execSync } = require('child_process');

// 尝试获取ffmpeg路径
let ffmpegPath;
try {
    // 使用@ffmpeg-installer/ffmpeg替代ffmpeg-static
    const ffmpegInstaller = require('@ffmpeg-installer/ffmpeg');
    ffmpegPath = ffmpegInstaller.path;
    console.log('FFmpeg路径:', ffmpegPath);
} catch (e) {
    // 如果ffmpeg-installer不可用，尝试寻找系统中安装的ffmpeg
    console.warn("FFmpeg installer not found, trying system ffmpeg...");
    // 在Windows环境下，可能需要检查特定位置
    ffmpegPath = 'ffmpeg';
}

if (ffmpegPath) {
    ffmpeg.setFfmpegPath(ffmpegPath);
} else {
    console.error('FFmpeg not found. Please install ffmpeg and ensure it is in your PATH or install @ffmpeg-installer/ffmpeg');
}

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
 * @returns {string} - 临时音频文件路径
 */
function extractAudioData(inputPath) {
    const fileBuffer = fs.readFileSync(inputPath);
    
    // 检查NCM文件头
    if (!isValidNCMFile(fileBuffer)) {
        throw new Error('Invalid NCM file format');
    }

    // 创建唯一临时文件用于后续处理，避免多文件处理时冲突
    const inputName = path.basename(inputPath, '.ncm');
    const tempFilePath = path.join(path.dirname(inputPath), `temp_decrypted_audio_${inputName}.raw`);

    // 尝试使用Python脚本解密
    try {
        const pythonScriptPath = path.join(__dirname, 'ncm_decrypt.py');
        const cmd = `python "${pythonScriptPath}" "${inputPath}" "${tempFilePath}"`;
        console.log(`执行Python解密脚本: ${cmd}`);
        
        const result = execSync(cmd, { encoding: 'utf-8' });
        console.log(result);
        
        if (!fs.existsSync(tempFilePath)) {
            throw new Error('Python解密脚本未能生成音频文件');
        }
        
        return tempFilePath;
    } catch (error) {
        console.error('Python解密失败:', error.message);
        console.log('尝试使用内置解密算法...');
        
        // 如果Python脚本失败，回退到之前的解密算法
        // （这里保留之前的解密逻辑作为备用）
        const f = fileBuffer;
        console.log(`文件总大小: ${f.length}`);

        // 读取加密的密钥数据 (从偏移量0x08开始)
        let keyData;
        if (f.length > 0x108) {
            keyData = f.slice(0x08, 0x108);
        } else {
            throw new Error('文件太小，无法解析NCM格式');
        }

        // 解密密钥数据
        for (let i = 0; i < keyData.length; i++) {
            keyData[i] ^= 0x64;
        }
        
        // 生成解密表 (RC4算法)
        const s = new Uint8Array(256);
        for (let i = 0; i < 256; i++) {
            s[i] = i;
        }
        
        let j = 0;
        for (let i = 0; i < 256; i++) {
            j = (j + s[i] + keyData[i % keyData.length]) & 0xff;
            [s[i], s[j]] = [s[j], s[i]];
        }

        // 读取元数据大小和音频数据大小
        let audioStart = 0x108; // 默认音频数据起始位置
        
        if (f.length > 0x2c) {
            const metaSize = f.readUInt32LE(0x24);
            const imageHeaderSize = f.readUInt32LE(0x2c);
            console.log(`元数据大小: ${metaSize}, 图片数据大小: ${imageHeaderSize}`);
            
            // 计算音频数据起始位置
            audioStart = 0x108;
            if (metaSize > 0) {
                audioStart += 4 + metaSize; // 4字节的元数据长度 + 元数据内容
            }
            
            if (imageHeaderSize > 0) {
                audioStart += 4 + imageHeaderSize; // 4字节的图片长度 + 图片内容
            }
        }

        console.log(`音频数据起始位置: ${audioStart}`);
        
        // 读取加密的音频数据
        const encryptedAudioData = f.slice(audioStart);
        console.log(`加密音频数据大小: ${encryptedAudioData.length}`);

        // 使用RC4解密算法解密音频数据
        const decryptedAudioData = new Uint8Array(encryptedAudioData.length);
        let i = 0;
        j = 0;
        
        for (let k = 0; k < encryptedAudioData.length; k++) {
            i = (i + 1) & 0xff;
            j = (j + s[i]) & 0xff;
            [s[i], s[j]] = [s[j], s[i]];
            const t = (s[i] + s[j]) & 0xff;
            decryptedAudioData[k] = encryptedAudioData[k] ^ s[t];
        }
        
        console.log(`解密音频数据大小: ${decryptedAudioData.length}`);

        // 验证解密后的数据是否为有效的音频数据（检查常见音频文件头）
        if (decryptedAudioData.length < 10) {
            console.warn(`警告: 解密后的数据太小 (${decryptedAudioData.length} 字节)，可能解密失败`);
        }
        
        // 检查是否包含常见的音频格式头部
        const headerBytes = decryptedAudioData.slice(0, 10);
        const headerString = String.fromCharCode(...headerBytes);
        
        // 检查是否包含MP3或FLAC头部
        const isMP3 = decryptedAudioData[0] === 0xFF && (decryptedAudioData[1] & 0xE0) === 0xE0;
        const isFLAC = headerString.startsWith('fLaC');
        const isAAC = headerString.startsWith('!ADIF') || (decryptedAudioData[0] === 0xFF && (decryptedAudioData[1] & 0xF0) === 0xF0);
        
        if (!isMP3 && !isFLAC && !isAAC) {
            console.log(`音频数据头部信息: ${Array.from(headerBytes).map(b => b.toString(16).padStart(2, '0')).join(' ')} | ${headerString}`);
        }
        
        // 创建唯一临时文件用于后续处理，避免多文件处理时冲突
        const tempFilePathFallback = path.join(path.dirname(inputPath), `temp_audio_data_${inputName}`);
        fs.writeFileSync(tempFilePathFallback, Buffer.from(decryptedAudioData));
        
        return tempFilePathFallback;
    }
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
            ffmpeg()
                .input(tempAudioPath)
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