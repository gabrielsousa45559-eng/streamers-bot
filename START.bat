@echo off
setlocal
cd /d "%~dp0"
title Estudio Streamer - Distrito RP

where node >nul 2>&1
if errorlevel 1 (
  echo Node.js nao foi encontrado. Instale Node.js 20.19 ou superior e tente novamente.
  pause
  exit /b 1
)

node -e "const v=process.versions.node.split('.').map(Number);process.exit(v[0]>20||(v[0]===20&&v[1]>=19)?0:1)"
if errorlevel 1 (
  echo Este bot precisa do Node.js 20.19 ou superior.
  pause
  exit /b 1
)

if not exist ".env" (
  echo Arquivo .env nao encontrado. Preencha o .env que acompanha o projeto.
  pause
  exit /b 1
)
findstr /r /x "DISCORD_TOKEN=" .env >nul && goto missing_discord
findstr /r /x "DISCORD_CLIENT_ID=" .env >nul && goto missing_discord

findstr /l /c:"DISCORD_GUILD_ID=[INSERIR_ID_AQUI]" .env >nul && goto missing_guild
findstr /l /c:"mysql://usuario:senha@" .env >nul && goto missing_database

echo Instalando dependencias...
call npm install
if errorlevel 1 goto failed

echo Gerando o cliente Prisma...
call npm run db:generate
if errorlevel 1 goto failed

echo Criando/atualizando as tabelas MySQL...
call npm run db:push
if errorlevel 1 goto failed

echo Compilando o bot...
call npm run build
if errorlevel 1 goto failed

echo Publicando o comando administrativo /config...
call npm run commands
if errorlevel 1 goto failed

echo Iniciando Estudio Streamer...
call npm start
goto end

:missing_discord
echo Preencha DISCORD_TOKEN e DISCORD_CLIENT_ID no .env.
echo Para obter o token do bot, use Discord Developer Portal ^> sua aplicacao ^> Bot.
pause
exit /b 1

:missing_guild
echo DISCORD_GUILD_ID ainda esta como placeholder. Preencha o ID numerico do servidor no .env.
pause
exit /b 1

:missing_database
echo DATABASE_URL ainda esta com o exemplo. Preencha a URL remota do MySQL.
pause
exit /b 1

:failed
echo A inicializacao parou por causa do erro acima. Confira a mensagem exibida e os valores do .env.
pause
exit /b 1

:end
pause
endlocal
