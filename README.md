# Bot — Estúdio Streamer Distrito RP

Bot Discord em TypeScript, discord.js v14, Supabase/PostgreSQL e API Express autenticada.

## Configurar e iniciar

1. Copie `.env.example` para `.env` e preencha token Discord, IDs, `SUPABASE_URL` e `SUPABASE_SERVICE_ROLE_KEY`.
2. No painel do Supabase, abra SQL Editor, cole e execute `supabase/schema.sql` uma vez para criar as tabelas.
3. O bot requer o Supabase para iniciar e persistir formulários, métricas, aprovações e histórico. Use a chave service role apenas no ambiente privado do bot; nunca no site/navegador.
4. Execute `START.bat` ou `npm start`.

Na Shard Cloud, configure as variáveis `SUPABASE_URL` e `SUPABASE_SERVICE_ROLE_KEY` no app do bot e defina o comando de inicialização como `npm start`.

```sh
npm install
npm run build
npm run commands
npm start
```

O comando `/config publicar-todos` publica ou atualiza os painéis nos canais configurados. Os usuários interagem por painéis e botões dentro das mensagens.

## Conexão com o site

O Express fornece endpoints privados em `/api/v1` com bearer token, incluindo lives, métricas, rankings, ausências, vouchers e relatórios. No ambiente do site, `BOT_API_URL` aponta para o endereço do bot e `BOT_API_TOKEN` recebe o mesmo valor de `API_BEARER_TOKEN`. Não envie o `.env` para o GitHub.

Consulte o [guia geral](../README.md) e o [guia do site](../site/README.md) para separar hospedagem e variáveis.
