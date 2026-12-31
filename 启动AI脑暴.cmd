@echo off
setlocal
chcp 65001 >nul
set "ROOT=%~dp0"
set "EDGE=C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"

if not exist "%EDGE%" (
  echo 未找到 Microsoft Edge，请先安装 Edge。
  pause
  exit /b 1
)

if not exist "%ROOT%dist-extension\manifest.json" (
  echo 未找到 AI脑暴扩展，请确认启动器与 dist 文件夹在一起。
  pause
  exit /b 1
)

start "" "%EDGE%" ^
  "--user-data-dir=%ROOT%edge-profile" ^
  "--load-extension=%ROOT%dist-extension" ^
  --disable-features=msFeatureGroupNewLookAndFeelHoldout ^
  --no-first-run ^
  --no-default-browser-check

rem 等待扩展完成初始化，再打开面板，避免页面被提前拦截。
%SystemRoot%\System32\ping.exe 127.0.0.1 -n 4 >nul
start "" "%EDGE%" ^
  "--user-data-dir=%ROOT%edge-profile" ^
  "chrome-extension://fenkbcngmbbdpcandmdffhikjhngjdfl/workspace/index.html"

endlocal
