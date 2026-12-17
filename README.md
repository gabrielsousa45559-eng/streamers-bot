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

## Lives, Influencer e views

O painel **Métricas** oferece os botões **Métricas • Lives** e **Influencer • Posts**; **Estou On** abre o canal de anúncio de live. No formulário de lives, informe data, início, finalização, duração e média de espectadores. Na etapa 2, informe o link e as visualizações e anexe o comprovante obrigatório. O horário final é usado para validar a duração, inclusive quando a live passa da meia-noite; a plataforma é identificada pelo link. Por limite de campos do Discord, os dados são enviados em duas etapas. Influencer tem campos de data, link, interações, plataforma e comprovante.

As duas partes da live formam um único envio: a primeira salva um rascunho privado e **não** cria aprovação para a equipe; só depois da segunda etapa completa (com foto) o bot cria uma métrica pendente e publica no canal de revisão. Para membros já acertados no Discord, o perfil de métricas é criado automaticamente a partir do cargo Level 1–4 ou Influencer configurado; não é necessário aprovar outro formulário de streamer. Configure o canal de revisão pelo `/config canal` ou por `CHANNEL_METRICS_REVIEW_ID` (e os canais específicos de Influencer/Views).

Para uma base já criada, execute cada migração ainda não aplicada em Supabase → SQL Editor → New query → Run. A migração `20261217_creator_earnings.sql` cria a categoria Influencer e as tabelas/função de cálculo; `20261217_live_total_views.sql` adiciona a contagem de visualizações às lives; `20261217_live_end_time.sql` adiciona o horário final. `supabase/schema.sql` inclui todas para uma instalação nova. Depois reinicie o bot. As tabelas de métricas são acessadas pelo bot usando a chave privada `SUPABASE_SERVICE_ROLE_KEY`.

Configure os canais novos com `/config canal`: **Revisão • Influencer**, **Aprovadas • Influencer**, **Revisão • Views** e **Aprovadas • Views**. A fila de lives continua usando os canais de métricas existentes. O cargo de Influencer é opcional e pode ser configurado em `/config cargo`.

O cálculo puro está em `src/services/creator-earnings.ts`; a suíte focada nos casos de borda roda com `npm run test:earnings`. Para registrar as opções de comando atualizadas, rode `npm run commands` uma vez. Depois use `/config publicar metricas` para atualizar a mensagem do painel.

Os valores seguem a configuração pedida: lives somam até 120 minutos por dia em ordem de início, calculam média de espectadores ponderada pelo tempo e aplicam a faixa diária; post paga 25 centavos por interação até R$ 33,33; views pagam R$ 1,00 por mil visualizações. O extrato mostra apenas ganhos aprovados e é servido pela API autenticada consumida tanto pelo painel do criador quanto pelo da staff.
