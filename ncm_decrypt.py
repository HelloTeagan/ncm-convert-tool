#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
NCM文件解密工具
该脚本用于将NCM格式文件转换为普通音频格式
"""

import sys
import struct
import os
import binascii

def de_key(bin_data):
    """解密密钥"""
    byte_data = bytearray()
    for i in range(len(bin_data)):
        byte_data.append(bin_data[i] ^ 0x64)
    return bytes(byte_data)

def de_data(bin_data, key_data):
    """解密音频数据"""
    byte_data = bytearray(bin_data)
    key_len = len(key_data)
    for i in range(len(byte_data)):
        byte_data[i] ^= key_data[i % key_len]
    return bytes(byte_data)

def decrypt_ncm_file(input_path, output_path):
    """解密NCM文件"""
    try:
        with open(input_path, 'rb') as f:
            header = f.read(8)
            if header[:4] != b'CTEN' and header[:4] != b'CTEX':
                print(f"错误: {input_path} 不是有效的NCM文件")
                return False
            
            # 跳过头部
            f.seek(0x08)
            key_len = struct.unpack('<I', f.read(4))[0]
            key_data = de_key(f.read(key_len))
            
            # 丢弃掉前面的255个字节
            key_data = key_data[255:]
            
            # 跳过元数据
            f.seek(0x24)
            meta_len = struct.unpack('<I', f.read(4))[0]
            if meta_len > 0:
                meta_data = f.read(meta_len)
            
            # 读取音频数据大小
            audio_size = struct.unpack('<I', f.read(4))[0]
            
            # 跳过封面图片大小
            f.seek(0x2c)
            image_size = struct.unpack('<I', f.read(4))[0]
            
            # 跳到音频数据位置
            f.seek(0x108)
            if meta_len > 0:
                f.seek(meta_len, 1)
            if image_size > 0:
                f.seek(image_size, 1)
            
            # 读取音频数据
            audio_data = f.read()
            
            # 解密音频数据
            decrypted_audio = de_data(audio_data, key_data)
            
            # 写入输出文件
            with open(output_path, 'wb') as out_f:
                out_f.write(decrypted_audio)
            
            print(f"成功解密: {input_path} -> {output_path}")
            return True
            
    except Exception as e:
        print(f"解密失败: {str(e)}")
        return False

def main():
    if len(sys.argv) < 3:
        print("用法: python ncm_decrypt.py <输入.ncm> <输出.音频文件>")
        return 1
    
    input_file = sys.argv[1]
    output_file = sys.argv[2]
    
    if not os.path.exists(input_file):
        print(f"错误: 输入文件 {input_file} 不存在")
        return 1
    
    success = decrypt_ncm_file(input_file, output_file)
    return 0 if success else 1

if __name__ == '__main__':
    sys.exit(main())