# Registro e ganhos de criadores

## Modelo de dados

- `streamers`: identidade Discord/cidade, nível e `creator_type` (`STREAMER` ou `INFLUENCER`).
- `metric_submissions`: lives. Guarda data real da live, hora de início e finalização, minutos calculados, média de espectadores, visualizações totais, link, plataforma, comprovante, estado e revisão.
- `live_daily_earnings`: agregado por criador e dia. A RPC `recalculate_live_day` recalcula minutos elegíveis, média ponderada e valor ao aprovar ou recusar uma live daquele dia.
- `influencer_posts`: posts com data de publicação, plataforma, link, interações, comprovante e estado. Índice único impede mais de um post pendente/aprovado por criador e dia; um post recusado pode ser corrigido e reenviado.
- `view_submissions`: visualizações, data do conteúdo, plataforma, link, comprovante, estado e valor calculado.
- `creator_submission_drafts`: etapa temporária entre o modal de dados e o modal privado de comprovante; expira em 30 minutos.
- `creator_approval_logs`: decisão, revisor, motivo, cálculo e snapshot de cada envio revisado.

## Regras de cálculo

As funções puras e tipadas ficam em `src/services/creator-earnings.ts`. As quantias são guardadas em centavos inteiros.

Para lives, os registros aprovados são ordenados por horário. O cálculo considera as primeiras 120 min do dia; com menos que isso, o valor é zero. A média de espectadores é ponderada pelos minutos considerados e arredondada a duas casas antes de selecionar a faixa: até 5 = R$ 17,00; 6–10 = R$ 19,00; 11–20 = R$ 22,00; 21–30 = R$ 25,00; 31–40 = R$ 28,00; 41–49 = R$ 30,00; 50+ = R$ 33,33. Cada aprovação/recusa recalcula o consolidado, inclusive se já havia outra live na data.

Para Influencer, é aceita uma publicação por data publicada (não pela data do envio). Valor = (curtidas + comentários + reposts) × 25 centavos, limitado a R$ 33,33 por post.

Para views, valor = visualizações / 1.000 reais, convertido a centavos. Os três tipos têm filas independentes. Views são exibidas em um subtotal de bonificação próprio, separado do subtotal de voucher de lives + Influencer. Só aprovados somam no extrato e nos totais do painel; métricas completas de lives continuam sendo usadas para ranking e metas de horas.

## Fluxo no Discord

1. O painel **Métricas** contém os botões **Métricas • Lives** e **Influencer • Posts**. **Estou On** abre o canal configurado para anúncios.
2. O criador envia live por um único modal com data/início, finalização/duração, média/visualizações, link e comprovante obrigatório. A duração informada é validada contra os horários e aceita lives que terminam após a meia-noite. A plataforma é identificada pelo link. A fila de aprovação só recebe o envio depois que todos os campos e a imagem são enviados juntos.
3. O bot envia os dados e a imagem à fila específica, com **Aprovar** e **Recusar**.
4. A decisão grava revisor, data, valor e snapshot. O criador recebe DM; aprovados também recebem publicação no canal de aprovados configurado.
5. `/api/v1/streamers/:discordId` retorna totais do ciclo, acumulado e até 200 itens de extrato. O site usa a sessão Discord do próprio criador. `/api/v1/staff/streamers` traz totais por pessoa para a equipe.

## Instalação e conferência

1. No banco atual, se ainda não aplicou, execute `supabase/migrations/20261217_creator_earnings.sql` e depois `supabase/migrations/20261217_live_total_views.sql` em Supabase → SQL Editor → New query → Run. Para uma instalação nova, `supabase/schema.sql` já inclui ambas.
2. Atualize/reinicie o bot e o site. Rode `npm run commands` no bot para publicar a nova opção Influencer no formulário e os botões atuais do painel; depois use `/config publicar metricas` no canal do painel para atualizar a mensagem.
3. Configure as filas novas em `/config canal`: `influencerReviewChannelId`, `influencerApprovedChannelId`, `viewsReviewChannelId`, `viewsApprovedChannelId`. A revisão/aprovação de lives segue os canais de métricas já existentes.
4. Rode `npm run test:earnings` para a suíte das regras puras e `npm run build` para compilar o bot. Os testes cobrem 1h40, 1h + 1h com ponderação, corte cronológico acima de 2h, datas retroativas, post duplicado, limites de engajamento e valores de views.
