# Bot — Estúdio Streamer Distrito RP

Bot Discord em TypeScript, discord.js v14, Prisma/MySQL e API Express autenticada.

## Configurar e iniciar

1. Copie `.env.example` para `.env` e preencha token Discord, IDs e conexão MySQL.
2. Para iniciar sem MySQL durante um teste visual/limitado, defina `BOT_ONLY_MODE=true`. Os dados mantidos em memória podem se perder ao reiniciar.
3. Para banco, API, métricas, `/config` e histórico, configure MySQL e use `BOT_ONLY_MODE=false`.
4. Execute `START.bat` ou os comandos abaixo.

```sh
npm install
npm run db:generate
npm run db:push
npm run build
npm run commands
npm start
```

O comando `/config publicar-todos` publica ou atualiza os painéis nos canais configurados. Os usuários interagem por painéis e botões dentro das mensagens.

## Conexão com o site

O Express fornece endpoints privados em `/api/v1` com bearer token, incluindo lives, métricas, rankings, ausências, vouchers e relatórios. Defina `BOT_ONLY_MODE=false`; no ambiente do site, `BOT_API_URL` aponta para o endereço do bot e `BOT_API_TOKEN` recebe o mesmo valor de `API_BEARER_TOKEN`. Não envie o `.env` para o GitHub.

Consulte o [guia geral](../README.md) e o [guia do site](../site/README.md) para separar hospedagem e variáveis.
