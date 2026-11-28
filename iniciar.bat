@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Amigo Oculto - deixe esta janela aberta

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo  [X] Node.js nao encontrado.
  echo      Instale a versao LTS em https://nodejs.org e rode este arquivo de novo.
  echo.
  pause
  exit /b 1
)

if exist node_modules goto senha
echo.
echo  Instalando dependencias (so na primeira vez)...
call npm install --no-fund --no-audit
if errorlevel 1 (
  echo  [X] Falha ao instalar. Verifique a internet e tente de novo.
  pause
  exit /b 1
)

:senha
if exist .env goto iniciar
echo.
set "SENHA="
set /p "SENHA=Crie uma senha para o painel (use letras e numeros): "
if "%SENHA%"=="" goto senha
> .env echo ADMIN_SENHA=%SENHA%
findstr /v /b "ADMIN_SENHA=" .env.example >> .env
echo  Senha salva no arquivo .env

:iniciar
echo.
set "PORTA=3000"
for /f "tokens=1,* delims==" %%a in ('findstr /b "PORTA=" .env') do set "PORTA=%%b"
start "" cmd /c "timeout /t 4 >nul & start http://localhost:%PORTA%"
call npm start
pause
