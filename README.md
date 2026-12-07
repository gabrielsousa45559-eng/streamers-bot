# Bot — Estúdio Streamer Distrito RP

Bot Discord em TypeScript, discord.js v14, Prisma/MySQL e API Express autenticada.

## Configurar e iniciar

1. Copie `.env.example` para `.env` e preencha token Discord, IDs e conexão MySQL.
2. O bot requer MySQL para iniciar e persistir formulários, métricas, aprovações e histórico.
4. Defina `DATABASE_URL` com a URL MySQL do provedor (incluindo usuário, senha, host, porta e banco). O bot extrai a configuração dessa URL; não é necessário preencher `DB_HOST`, `DB_USER` ou campos separados.
5. Execute `START.bat` ou os comandos abaixo.

Na Shard Cloud, configure o comando de inicialização como `npm start`. Ele gera o Prisma Client no próprio ambiente antes de executar o bot. Não use `tsx src/index.ts` diretamente.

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

O Express fornece endpoints privados em `/api/v1` com bearer token, incluindo lives, métricas, rankings, ausências, vouchers e relatórios. No ambiente do site, `BOT_API_URL` aponta para o endereço do bot e `BOT_API_TOKEN` recebe o mesmo valor de `API_BEARER_TOKEN`. Não envie o `.env` para o GitHub.

Consulte o [guia geral](../README.md) e o [guia do site](../site/README.md) para separar hospedagem e variáveis.
