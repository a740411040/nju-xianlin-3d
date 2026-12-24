@echo off
chcp 65001 >nul
cd /d "%~dp0"
title 南京大学仙林校区 3D 漫游
echo 正在启动南京大学仙林校区 3D 展示服务...
python -X utf8 "scripts\launch.py"
pause
