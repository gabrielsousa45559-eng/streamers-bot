import { ActionRowBuilder, AttachmentBuilder, ButtonInteraction, ChatInputCommandInteraction, ChannelType, Client, ContainerBuilder, Events, FileUploadBuilder, LabelBuilder, MediaGalleryBuilder, MediaGalleryItemBuilder, MessageFlags, ModalBuilder, ModalSubmitInteraction, PermissionFlagsBits, SectionBuilder, SeparatorBuilder, TextDisplayBuilder, TextInputBuilder, TextInputStyle, ThumbnailBuilder, ButtonStyle } from 'discord.js';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { DateTime } from 'luxon';
import { dbPayload, dbResult, supabase } from '../db';
import { env } from '../config';
import { button, embed, linkButton, validHttpUrl } from '../lib/ui';
import { finishLive, getOrCreateStreamer, leaderboard, openLive, periodMinutes, voucherEligibleMinutes } from '../services/streamers';
import { applyConfiguredInfluencerRole, applyConfiguredStreamerRole, decideApplication, decideMetric, type StreamerLevel } from '../services/review';
import { calculateLiveDay, creatorCycleCapCents, formatBRL, influencerPostAmountCents, isValidClockTime, parseCreatorDate, parseDuration, viewsAmountCents } from '../services/creator-earnings';
import { setConfig, setGoals, setPanelText } from '../services/panels';
import { panelTitles } from '../panels/content';
import { publicPanelKinds, publishPanel } from '../panels/publish';

const questions = ['Nome do Canal / Perfil', 'Plataforma principal (TikTok, YouTube, Twitch, Kick ou outra)', 'Link direto do canal', 'Idade real', 'Quantidade de seguidores/inscritos', 'ID na cidade (ou se ainda vai criar)', 'Nome do personagem na cidade', 'Profissão do personagem na cidade', 'Há quanto tempo joga GTA RP e qual o foco do conteúdo?', '[RP — Metagaming] O que faria se o chat passasse informação privilegiada durante uma ação?', '[RP — Amor à Vida] Como reagiria sob a mira de uma arma em abordagem ou sequestro?', 'Por que quer representar a cidade e quantas vezes por semana costuma fazer live?', 'Foto do perfil (envie uma imagem como anexo)'];
const DEFAULT_LIVE_ANNOUNCEMENTS_CHANNEL_ID = '1579548716472475851';
const DEFAULT_FORM_APPROVED_CHANNEL_ID = '1578855415113060446';
const DEFAULT_ABSENCE_LOG_CHANNEL_ID = '1582390737180434452';
const DEFAULT_ABSENCE_ROLE_ID = '1582390955531706409';
const PREVIOUS_ABSENCE_ROLE_ID = '1578855413393268888';
const DEFAULT_VOUCHER_ROLE_ID = '1578855413720289388';
const PREVIOUS_VOUCHER_ROLE_ID = '1578855413720289380';
const DEFAULT_GENERAL_STREAMER_ROLE_ID = '1578855413766557743';
const forms = new Map<string, { id: string; answers: string[]; step: number; last: number }>();
type Field = [string, string, TextInputStyle, boolean];
const short = (id: string, label: string, required = true): Field => [id, label, TextInputStyle.Short, required];
const para = (id: string, label: string, required = true): Field => [id, label, TextInputStyle.Paragraph, required];
function makeModal(id: string, title: string, fields: Field[]) { return new ModalBuilder().setCustomId(id).setTitle(title).addComponents(...fields.map(([key, label, style, required]) => new ActionRowBuilder<TextInputBuilder>().addComponents(new TextInputBuilder().setCustomId(key).setLabel(label).setStyle(style).setRequired(required)))); }
function earningModal(type: 'LIVE' | 'INFLUENCER' | 'VIEWS') {
  const modal = new ModalBuilder().setCustomId(`earning:${type.toLowerCase()}`).setTitle(type === 'LIVE' ? 'MÉTRICA • LIVE' : type === 'INFLUENCER' ? 'MÉTRICA • POST' : 'MÉTRICA • VIEWS');
  const inputs: Array<{ id: string; label: string; placeholder?: string }> = type === 'LIVE'
    ? [{ id: 'dateTime', label: 'Data e início DD/MM/AAAA HH:mm', placeholder: 'Ex.: 17/12/2026 19:30' }, { id: 'endDuration', label: 'Finalização e duração', placeholder: 'Ex.: 22:00, 02:30' }, { id: 'audienceViews', label: 'Média de espectadores e visualizações', placeholder: 'Ex.: 15, 8500' }, { id: 'link', label: 'Link da live', placeholder: 'https://...' }]
    : type === 'INFLUENCER'
      ? [{ id: 'date', label: 'Data de publicação DD/MM/AAAA' }, { id: 'link', label: 'Link do post' }, { id: 'engagement', label: 'Curtidas, comentários, reposts', placeholder: 'Ex.: 100, 20, 5' }, { id: 'platform', label: 'Plataforma do post' }]
      : [{ id: 'date', label: 'Data do conteúdo DD/MM/AAAA' }, { id: 'link', label: 'Link do conteúdo' }, { id: 'views', label: 'Total de visualizações' }, { id: 'platform', label: 'Plataforma do conteúdo' }];
  for (const input of inputs) { const field = new TextInputBuilder().setCustomId(input.id).setStyle(TextInputStyle.Short).setRequired(true); if (input.placeholder) field.setPlaceholder(input.placeholder); modal.addLabelComponents(new LabelBuilder().setLabel(input.label).setTextInputComponent(field)); }
  modal.addLabelComponents(new LabelBuilder()
    .setLabel(type === 'LIVE' ? 'COMPROVANTE OBRIGATÓRIO • foto/print da live' : 'Comprovante • envie uma foto/print')
    .setDescription(type === 'LIVE' ? 'Anexe a imagem que comprova a transmissão. O envio não será aceito sem ela.' : 'Anexe a imagem que comprova este post/conteúdo.')
    .setFileUploadComponent(new FileUploadBuilder().setCustomId('proof').setMinValues(1).setMaxValues(1).setFileTypes('image').setRequired(true)));
  return modal;
}
function liveDetailsModal(id: string) {
  const modal = new ModalBuilder().setCustomId(`earning:live:finish:${id}`).setTitle('LIVE • VIEWS + FOTO (2/2)');
  for (const [key, label] of [['link', 'Link da live'], ['views', 'Total de visualizações']] as const) modal.addLabelComponents(new LabelBuilder().setLabel(label).setTextInputComponent(new TextInputBuilder().setCustomId(key).setStyle(TextInputStyle.Short).setRequired(true)));
  return modal.addLabelComponents(new LabelBuilder().setLabel('COMPROVANTE OBRIGATÓRIO • anexe a foto/print').setDescription('Sem a imagem não é possível enviar a live para aprovação.').setFileUploadComponent(new FileUploadBuilder().setCustomId('proof').setMinValues(1).setMaxValues(1).setFileTypes('image').setRequired(true)));
}
function earningProofModal(type: string, id: string) {
  const modal = new ModalBuilder().setCustomId(`earning:proof:${type}:${id}`).setTitle('ANEXAR COMPROVANTE');
  if (type !== 'VIEWS') modal.addLabelComponents(new LabelBuilder().setLabel('Plataforma').setDescription('Ex.: TikTok, Twitch, YouTube ou Kick.').setTextInputComponent(new TextInputBuilder().setCustomId('platform').setStyle(TextInputStyle.Short).setRequired(true)));
  return modal.addLabelComponents(new LabelBuilder().setLabel('Print / comprovante').setDescription('Anexe uma imagem para a equipe revisar.').setFileUploadComponent(new FileUploadBuilder().setCustomId('proof').setMinValues(1).setMaxValues(1).setFileTypes('image').setRequired(true)));
}
const nonNegative = (value: string) => /^\d+$/.test(value.trim()) && Number.isSafeInteger(Number(value)) ? Number(value) : null;
async function creatorProfile(guildId: string, userId: string) {
  const existing = await dbResult<any>(supabase.from('streamers').select('*').eq('guild_id', guildId).eq('discord_id', userId).eq('active', true).maybeSingle());
  if (existing) return existing;

  // Roster members already assigned a tier in Discord do not need a second application approval.
  // Their existing tier/Influencer role is the authorization; this only creates the metrics profile.
  const { client } = await import('../bot/client');
  const guild = await client.guilds.fetch(guildId);
  const member = await guild.members.fetch(userId).catch(() => null);
  if (!member) return null;
  const settings = await config(guildId);
  const roleId = (key: string, envKey: string) => {
    const value = process.env[envKey]?.trim();
    return value && !value.includes('[INSERIR') ? value : typeof settings[key] === 'string' ? settings[key] as string : '';
  };
  const influencerRoleId = roleId('influencerRoleId', 'ROLE_INFLUENCER_ID');
  const generalRoleId = roleId('generalStreamerRoleId', 'ROLE_STREAMER_GENERAL_ID');
  const tierRoles = [
    ['LEVEL_4', roleId('streamerLevel4RoleId', 'ROLE_STREAMER_LEVEL_4_ID')],
    ['LEVEL_3', roleId('streamerLevel3RoleId', 'ROLE_STREAMER_LEVEL_3_ID')],
    ['LEVEL_2', roleId('streamerLevel2RoleId', 'ROLE_STREAMER_LEVEL_2_ID')],
    ['LEVEL_1', roleId('streamerLevel1RoleId', 'ROLE_STREAMER_LEVEL_1_ID')],
  ] as const;
  const level = tierRoles.find(([, id]) => id && member.roles.cache.has(id))?.[0] ?? null;
  const hasGeneralStreamerRole = generalRoleId && member.roles.cache.has(generalRoleId);
  const staffCanSubmitMetrics = member.permissions.has(PermissionFlagsBits.Administrator) || member.permissions.has(PermissionFlagsBits.ManageGuild);
  const creatorType = influencerRoleId && member.roles.cache.has(influencerRoleId) ? 'INFLUENCER' : level || hasGeneralStreamerRole || staffCanSubmitMetrics ? 'STREAMER' : null;
  if (!creatorType) return null;
  const nickname = member.nickname ?? member.user.username;
  const city = /^(.*?)\s*\|\s*(\d+)$/.exec(nickname);
  return dbResult<any>(supabase.from('streamers').upsert(dbPayload({
    guildId, discordId: userId, displayName: (city?.[1] || nickname).slice(0, 80), cityId: city?.[2] ?? null,
    creatorType, level: creatorType === 'STREAMER' ? level : null, active: true, approvedAt: new Date(),
  }), { onConflict: 'guild_id,discord_id' }).select('*').single());
}
async function explainMissingCreatorProfile(guildId: string, userId: string) {
  return 'Não encontrei um cargo de tier ativo nesta conta. Para liberar o envio, a equipe só precisa conferir/aplicar o cargo Level 1–4 (ou Influencer) e confirmar o ID desse cargo em /config cargo. Não é necessário aprovar outro formulário: depois disso, as duas etapas vão direto para aprovação da métrica.';
}
const reviewSettings = {
  LIVE: { review: 'metricReviewChannelId', approved: 'metricApprovedChannelId', reviewEnv: 'CHANNEL_METRICS_REVIEW_ID', approvedEnv: 'CHANNEL_METRICS_APPROVED_ID' },
  INFLUENCER: { review: 'influencerReviewChannelId', approved: 'influencerApprovedChannelId', reviewEnv: 'CHANNEL_INFLUENCER_REVIEW_ID', approvedEnv: 'CHANNEL_INFLUENCER_APPROVED_ID' },
  VIEWS: { review: 'viewsReviewChannelId', approved: 'viewsApprovedChannelId', reviewEnv: 'CHANNEL_VIEWS_REVIEW_ID', approvedEnv: 'CHANNEL_VIEWS_APPROVED_ID' },
} as const;
async function logCreatorDecision(guildId: string, streamerId: string, type: string, submissionId: string, approved: boolean, reviewerId: string, amountCents: number, snapshot: object, reason?: string) {
  await dbResult(supabase.from('creator_approval_logs').insert(dbPayload({ guildId, streamerId, submissionType: type, submissionId, decision: approved ? 'APPROVED' : 'REJECTED', reviewerId, reason: reason ?? null, amountCents: approved ? amountCents : 0, snapshot })));
}
async function config(guildId: string) { const row = await dbResult<any>(supabase.from('guild_configs').select('values').eq('guild_id', guildId).maybeSingle()); return (row?.values ?? {}) as Record<string, unknown>; }
async function isReviewer(i: ButtonInteraction | ModalSubmitInteraction) {
  if (!i.inGuild() || typeof i.member === 'string' || !i.member || !('roles' in i.member)) return false;
  if (i.memberPermissions?.has(PermissionFlagsBits.Administrator) || i.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) return true;
  const roleId = (await config(i.guildId)).reviewerRoleId;
  return typeof roleId === 'string' && 'cache' in i.member.roles && i.member.roles.cache.has(roleId);
}
async function audit(guildId: string, action: string, actorId?: string, subjectId?: string, details?: object) {
  await dbResult(supabase.from('audit_logs').insert(dbPayload({ guildId, action, actorId, subjectId, details })));
  const labels: Record<string, string> = {
    'application.submitted': 'Formulário recebido para análise', 'application.approved': 'Formulário aprovado e nível atribuído', 'application.rejected': 'Formulário reprovado; motivo enviado ao candidato',
    'metric.submitted': 'Métrica e comprovante enviados à fila de aprovação', 'metric.approved': 'Métrica aprovada e somada às metas/ranking', 'metric.rejected': 'Métrica recusada; motivo enviado ao streamer',
    'absence.started': 'Ausência registrada e cargo aplicado', 'absence.ended': 'Ausência encerrada e cargo removido',
    'live.started': 'Live iniciada e anúncio publicado', 'live.ended': 'Live encerrada',
    'ticket.opened.support': 'Ticket de suporte aberto', 'ticket.opened.questions': 'Ticket de dúvidas aberto', 'ticket.claimed': 'Ticket assumido por staff', 'ticket.member_added': 'Membro adicionado ao ticket', 'ticket.closed': 'Ticket encerrado e transcrição exportada',
  };
  const detailText = details ? `\n**Detalhes:** \`${JSON.stringify(details).slice(0, 900)}\`` : '';
  const subject = subjectId ? (/^\d{17,20}$/.test(subjectId) ? `<@${subjectId}> (\`${subjectId}\`)` : `\`${subjectId}\``) : '—';
  await sendConfiguredLog((await import('../bot/client')).client, guildId, 'botLogChannelId', embed(`📋 ${labels[action] ?? action}`, `**Ação:** ${action}\n**Responsável:** ${actorId ? `<@${actorId}>` : 'Sistema'}\n**Alvo/registro:** ${subject}${detailText}`)).catch(error => console.error('Falha ao publicar log de auditoria:', error));
}
async function reviewChannel(guildId: string, setting: string) {
  const envSetting: Record<string, string> = {
    formReviewChannelId: 'CHANNEL_FORM_REVIEW_ID', formApprovedChannelId: 'CHANNEL_FORM_APPROVED_ID',
    metricReviewChannelId: 'CHANNEL_METRICS_REVIEW_ID', metricApprovedChannelId: 'CHANNEL_METRICS_APPROVED_ID',
    influencerReviewChannelId: 'CHANNEL_INFLUENCER_REVIEW_ID', influencerApprovedChannelId: 'CHANNEL_INFLUENCER_APPROVED_ID',
    viewsReviewChannelId: 'CHANNEL_VIEWS_REVIEW_ID', viewsApprovedChannelId: 'CHANNEL_VIEWS_APPROVED_ID',
  };
  const configured = (await config(guildId))[setting];
  const envName = envSetting[setting] ?? '';
  const fromEnv = envName ? process.env[envName]?.trim() : undefined;
  const candidates = [...new Set([
    typeof configured === 'string' ? configured : '',
    fromEnv && !fromEnv.includes('[INSERIR') ? fromEnv : '',
  ].filter(Boolean))];
  if (!candidates.length) throw new Error(`Canal ${setting} não está configurado. Use /config canal ou preencha ${envName || setting} no ambiente do bot.`);
  const { client } = await import('../bot/client');
  for (const id of candidates) {
    const channel = await client.channels.fetch(id).catch(() => null);
    if (channel?.isTextBased() && !channel.isDMBased() && channel.guildId === guildId) return channel;
    console.error(`Canal configurado ${setting} (${id}) inválido/inacessível; tentando a próxima configuração.`);
  }
  throw new Error(`Nenhum canal válido encontrado para ${setting}. Confira ${envName || setting} e as permissões do bot.`);
}
async function sendDM(client: Client, userId: string, title: string, body: string) { const user = await client.users.fetch(userId); await user.send({ embeds: [embed(title, body)] }); }
function metricApprovalCard(title: string, description: string, fields: Array<{ name: string; value: string; inline?: boolean }>) {
  const card = embed(title, description).addFields(fields);
  const artwork = resolve('assets/painel-metricas.png');
  const files = existsSync(artwork) ? [new AttachmentBuilder(artwork, { name: 'metricas-distrito.png' })] : [];
  if (files.length) card.setImage('attachment://metricas-distrito.png');
  return { card, files };
}
function approvedCreatorMetric(type: 'LIVE' | 'INFLUENCER' | 'VIEWS', item: any, amountText: string, userId: string) {
  const title = type === 'LIVE' ? '✅ LIVE APROVADA' : type === 'INFLUENCER' ? '✅ POST DE INFLUENCER APROVADO' : '✅ VIEWS APROVADAS';
  const date = item.liveDate ?? item.publishedDate ?? item.contentDate ?? '—';
  const description = `Parabéns <@${userId}>! Seu envio foi conferido e aprovado pela equipe.\n\nAs informações já foram atualizadas no seu acompanhamento.`;
  const fields = type === 'LIVE'
    ? [
      { name: '📅 Data da live', value: String(date), inline: true },
      { name: '🕒 Horário', value: `${item.startTime ?? '—'} → ${item.endTime ?? '—'}`, inline: true },
      { name: '⏱️ Duração', value: `${Math.floor(Number(item.durationMinutes ?? 0) / 60)}h ${Number(item.durationMinutes ?? 0) % 60}min`, inline: true },
      { name: '👥 Média de espectadores', value: String(item.averageViewers ?? 0), inline: true },
      { name: '👀 Visualizações', value: Number(item.totalViews ?? 0).toLocaleString('pt-BR'), inline: true },
      { name: '📺 Plataforma', value: String(item.platform ?? '—'), inline: true },
      { name: '💰 Valor calculado', value: `**${amountText}**`, inline: false },
    ]
    : type === 'INFLUENCER'
      ? [
        { name: '📅 Data da publicação', value: String(date), inline: true },
        { name: '📺 Plataforma', value: String(item.platform ?? '—'), inline: true },
        { name: '💬 Engajamento', value: `${Number(item.likes ?? 0).toLocaleString('pt-BR')} curtidas · ${Number(item.comments ?? 0).toLocaleString('pt-BR')} comentários · ${Number(item.shares ?? 0).toLocaleString('pt-BR')} compartilhamentos`, inline: false },
        { name: '💰 Valor calculado', value: `**${amountText}**`, inline: true },
      ]
      : [
        { name: '📅 Data do conteúdo', value: String(date), inline: true },
        { name: '📺 Plataforma', value: String(item.platform ?? '—'), inline: true },
        { name: '👀 Visualizações', value: Number(item.views ?? 0).toLocaleString('pt-BR'), inline: true },
        { name: '💰 Valor calculado', value: `**${amountText}**`, inline: true },
      ];
  return metricApprovalCard(title, description, fields);
}
async function sendCreatorMetricApprovalDM(client: Client, userId: string, type: 'LIVE' | 'INFLUENCER' | 'VIEWS', item: any, amountText: string) {
  const user = await client.users.fetch(userId);
  const { card, files } = approvedCreatorMetric(type, item, amountText, userId);
  await user.send({ embeds: [card], files });
}
function decisionArt() { const configured = process.env.ASSET_FORM_BANNER_PATH?.trim(); const candidate = configured ? resolve(configured) : ''; const path = candidate && existsSync(candidate) ? candidate : resolve('assets/painel-formulario.png'); return existsSync(path) ? { files: [new AttachmentBuilder(path, { name: 'distrito-formulario.png' })], image: 'attachment://distrito-formulario.png' } : { files: [], image: undefined }; }
async function sendFormDecisionDM(client: Client, userId: string, approved: boolean, body: string) {
  const art = decisionArt();
  const card = embed(approved ? '🎉 FORMULÁRIO APROVADO' : '💛 SUA JORNADA CONTINUA', body);
  if (art.image) card.setImage(art.image);
  const user = await client.users.fetch(userId); await user.send({ embeds: [card], files: art.files });
}
async function sendFormApprovalAnnouncement(client: Client, guildId: string, userId: string, displayName: string, profession: string, category: string, level: string) {
  const settings = await config(guildId);
  const channelId = (typeof settings.formApprovedChannelId === 'string' && settings.formApprovedChannelId)
    || process.env.CHANNEL_FORM_APPROVED_ID?.trim() || DEFAULT_FORM_APPROVED_CHANNEL_ID;
  const channel = await client.channels.fetch(channelId).catch(() => null);
  if (!channel?.isTextBased() || channel.isDMBased()) throw new Error(`Canal de aprovações ${channelId} não encontrado ou inacessível.`);
  const art = decisionArt(); const card = embed('🎉 BOAS-VINDAS AO ESTÚDIO STREAMER!', `## Parabéns, <@${userId}>!\nSua inscrição foi aprovada e agora você faz parte do programa de criadores da **Distrito RP**.\n\n**Personagem:** ${displayName}\n**Profissão:** ${profession || 'Não informada'}\n**Categoria:** ${category}\n**Nível:** ${level ? level.replace('_', ' ') : 'Não se aplica'}\n\nPrepare seus conteúdos, acompanhe suas metas e conte novas histórias com a comunidade. Seja muito bem-vindo!`);
  if (art.image) card.setImage(art.image);
  await channel.send({ content: `<@${userId}>`, embeds: [card], files: art.files, allowedMentions: { users: [userId] } });
}
async function sendConfiguredLog(client: Client, guildId: string, setting: string, message: ReturnType<typeof embed>) {
  const settings = await config(guildId); const id = settings[setting];
  if (typeof id !== 'string') return;
  const channel = await client.channels.fetch(id).catch(() => null);
  if (channel?.isTextBased() && !channel.isDMBased()) await channel.send({ embeds: [message], allowedMentions: { parse: [] } });
}
function questionBanner() { const p = process.env.ASSET_FORM_BANNER_PATH; return p && !p.includes('[INSERIR') && existsSync(resolve(p)) ? [{ attachment: resolve(p), name: 'formulario.gif' }] : []; }
async function askQuestion(client: Client, userId: string) { const run = forms.get(userId); if (!run) return; run.last = Date.now(); await (await client.users.fetch(userId)).send({ embeds: [embed(`FORMULÁRIO • ${run.step + 1}/${questions.length}`, `**${questions[run.step]}**${run.step === questions.length - 1 ? '\n\nAnexe a imagem como arquivo.' : ''}\n\nVocê tem 10 minutos para responder. Digite **cancelar** para encerrar.`)] }); }
async function startForm(i: ButtonInteraction) {
  if (!i.guildId) return i.reply({ content: 'Abra este painel dentro do servidor.', ephemeral: true });
  if (forms.has(i.user.id)) return i.reply({ content: 'Você já tem um formulário em andamento na DM.', ephemeral: true });
  await i.deferReply({ ephemeral: true });
  try {
    if (await dbResult<any>(supabase.from('applications').select('id').eq('guild_id', i.guildId).eq('applicant_id', i.user.id).eq('status', 'PENDING').limit(1).maybeSingle())) return i.editReply('Seu formulário já está aguardando análise.');
    await i.user.createDM(); const record = await dbResult<any>(supabase.from('applications').insert(dbPayload({ guildId: i.guildId, applicantId: i.user.id, answers: [] })).select('*').single());
    forms.set(i.user.id, { id: record.id, answers: [], step: 0, last: Date.now() });
    await i.user.send({ embeds: [embed('📝 RECRUTAMENTO • ESTÚDIO STREAMER', 'Sua próxima história na Distrito começa aqui. Responda às perguntas no privado e, ao final, envie uma imagem do seu perfil. A equipe vai analisar sua inscrição.')] , files: questionBanner() });
    await askQuestion(i.client, i.user.id); return i.editReply('Enviei o formulário por mensagem privada.');
  } catch { forms.delete(i.user.id); return i.editReply('Não consegui enviar uma DM. Ative mensagens diretas deste servidor e tente de novo.'); }
}
async function submitForm(client: Client, guildId: string, userId: string, run: { id: string; answers: string[] }) {
  const app = await dbResult<any>(supabase.from('applications').update(dbPayload({ answers: run.answers, profileImageUrl: run.answers.at(-1), status: 'PENDING', submittedAt: new Date() })).eq('id', run.id).select('*').single()); forms.delete(userId);
  const channel = await reviewChannel(guildId, 'formReviewChannelId');
  const reviewEmbed = embed('📝 NOVO FORMULÁRIO • ESTÚDIO STREAMER', `**Candidato:** <@${userId}>\n**Níveis em ordem de força:** Level 4 → Level 3 → Level 2 → Level 1\n**Categorias:** Veterano / Criador (Levels 4–3) e Iniciante (Levels 2–1)\n\n${run.answers.slice(0, -1).map((answer, n) => `**${n + 1}. ${questions[n]}**\n${answer}`).join('\n\n')}`).setImage(run.answers.at(-1) ?? null);
  const message = await channel.send({ embeds: [reviewEmbed], components: [new ActionRowBuilder<any>().addComponents(button(`form:approve:${userId}:LEVEL_4`, 'Veterano • L4', ButtonStyle.Primary, '4️⃣'), button(`form:approve:${userId}:LEVEL_3`, 'Veterano • L3', ButtonStyle.Primary, '3️⃣'), button(`form:approve:${userId}:LEVEL_2`, 'Iniciante • L2', ButtonStyle.Success, '2️⃣'), button(`form:approve:${userId}:LEVEL_1`, 'Iniciante • L1', ButtonStyle.Success, '1️⃣')), new ActionRowBuilder<any>().addComponents(button(`form:approve:${userId}:INFLUENCER`, 'Influencer', ButtonStyle.Secondary, '📸'), button(`form:reject:${userId}`, 'Negar formulário', ButtonStyle.Danger, '✖️'))], allowedMentions: { users: [] } });
  await dbResult(supabase.from('applications').update(dbPayload({ reviewChannelId: message.channelId, reviewMessageId: message.id })).eq('id', app.id));
  await sendDM(client, userId, '✅ FORMULÁRIO ENVIADO', 'Sua inscrição foi encaminhada para avaliação. Você receberá a decisão por DM.');
  await audit(guildId, 'application.submitted', userId, app.id);
}
function bounds(period: 'week' | 'month') { const now = DateTime.now().setZone(env.TIMEZONE); const start = period === 'week' ? now.startOf('week') : now.startOf('month'); const end = period === 'week' ? start.plus({ weeks: 1 }) : start.plus({ months: 1 }); return { from: start.toUTC().toJSDate(), until: end.toUTC().toJSDate() }; }
async function currentCycleEarningsCents(streamerId: string) {
  const cycle = bounds('month');
  const fromDate = DateTime.fromJSDate(cycle.from).setZone(env.TIMEZONE).toFormat('yyyy-LL-dd');
  const untilDate = DateTime.fromJSDate(cycle.until).setZone(env.TIMEZONE).toFormat('yyyy-LL-dd');
  const [lives, posts, views] = await Promise.all([
    dbResult<any[]>(supabase.from('live_daily_earnings').select('amount_cents').eq('streamer_id', streamerId).gte('live_date', fromDate).lt('live_date', untilDate).limit(1000)),
    dbResult<any[]>(supabase.from('influencer_posts').select('likes,comments,shares').eq('streamer_id', streamerId).eq('status', 'APPROVED').gte('published_date', fromDate).lt('published_date', untilDate).limit(1000)),
    dbResult<any[]>(supabase.from('view_submissions').select('views').eq('streamer_id', streamerId).eq('status', 'APPROVED').gte('content_date', fromDate).lt('content_date', untilDate).limit(1000)),
  ]);
  return lives.reduce((sum, row) => sum + (Number(row.amountCents) || 0), 0)
    + posts.reduce((sum, row) => sum + influencerPostAmountCents(Number(row.likes) || 0, Number(row.comments) || 0, Number(row.shares) || 0), 0)
    + views.reduce((sum, row) => sum + viewsAmountCents(Number(row.views) || 0), 0);
}
async function notifyCycleCapReached(client: Client, userId: string, capCents: number | null, beforeCents: number, afterCents: number) {
  if (capCents === null || beforeCents >= capCents || afterCents < capCents) return;
  const user = await client.users.fetch(userId);
  await user.send({ embeds: [embed('🏆 TETO DE GANHOS DO CICLO ATINGIDO', `Parabéns! Você completou o teto mensal da sua categoria: **${formatBRL(capCents)}**.\n\nO limite considera em conjunto os ganhos de **Lives, Influencer e Views**. Os registros continuam visíveis no site; novos ganhos deste ciclo não aumentam o valor acima do teto. O ciclo reinicia no próximo mês.`)] });
}
function voucherMinimumMinutes(level: unknown) { return level === 'LEVEL_1' || level === 'LEVEL_2' ? 35 * 60 : level === 'LEVEL_3' || level === 'LEVEL_4' ? 48 * 60 : null; }
function durationLabel(minutes: number) { return `${Math.floor(minutes / 60)}h ${minutes % 60}min`; }
async function showRanking(i: ButtonInteraction) { const w = bounds('week'), m = bounds('month'); const [weekly, monthly] = await Promise.all([leaderboard(w.from, w.until), leaderboard(m.from, m.until)]); const list = (rows: typeof weekly) => rows.length ? rows.map((x, n) => `**${n + 1}.** ${x.streamer.displayName ?? ''} <@${x.streamer.discordId}> — **${(x.minutes / 60).toFixed(1)}h**`).join('\n') : '_Ainda sem métricas aprovadas._'; return i.reply({ embeds: [embed('🏆 RANKING DE STREAMERS', `**SEMANA**\n${list(weekly)}\n\n**MÊS**\n${list(monthly)}`)], ephemeral: true }); }
async function sendApprovedMetric(client: Client, guildId: string, item: Awaited<ReturnType<typeof decideMetric>>, amountText: string) {
  const channel = await reviewChannel(guildId, 'metricApprovedChannelId').catch(error => { console.error('Canal de métricas aprovadas não configurado:', error); return null; });
  if (!channel) return;
  const w = bounds('week'), m = bounds('month'); const [week, month, goal, voucherMinutes] = await Promise.all([periodMinutes(item.streamerId, w.from, w.until), periodMinutes(item.streamerId, m.from, m.until), dbResult<any>(supabase.from('guild_configs').select('*').eq('guild_id', guildId).maybeSingle()), voucherEligibleMinutes(item.streamerId, m.from, m.until)]);
  const weeklyGoal = goal?.weeklyGoalMinutes ?? 1080, monthlyGoal = goal?.monthlyGoalMinutes ?? 4320;
  const duration = (minutes: number) => `${Math.floor(minutes / 60)}h ${minutes % 60}min`;
  const remaining = (target: number, current: number) => current >= target ? '✅ Meta concluída' : `Faltam **${duration(target - current)}**`;
  const { card, files } = metricApprovalCard('✅ LIVE APROVADA • ACOMPANHAMENTO', `Parabéns <@${item.streamer.discordId}>! Sua live foi conferida e aprovada pela equipe. As horas já foram atualizadas no ranking e no seu acompanhamento.`, [
    { name: '🎮 Perfil', value: `${item.displayName ?? 'Streamer'}${item.cityId ? ` · ID ${item.cityId}` : ''}`, inline: true },
    { name: '📅 Data', value: item.liveDate ?? DateTime.fromJSDate(new Date(item.submittedAt)).setZone(env.TIMEZONE).toFormat('dd/LL/yyyy'), inline: true },
    { name: '⏱️ Aprovado agora', value: duration(item.durationMinutes), inline: true },
    { name: '📊 Meta semanal', value: `${duration(week)} / ${duration(weeklyGoal)}\n${remaining(weeklyGoal, week)}`, inline: true },
    { name: '🗓️ Meta mensal', value: `${duration(month)} / ${duration(monthlyGoal)}\n${remaining(monthlyGoal, month)}`, inline: true },
    { name: '🎟️ Voucher elegível no mês', value: `${duration(voucherMinutes)}\nLimite de 2h válidas por dia`, inline: true },
    { name: '💰 Voucher deste dia', value: `**${amountText}**`, inline: true },
    { name: 'ℹ️ Contabilização', value: 'Todas as horas aprovadas entram no ranking. O limite de 2h por dia se aplica somente ao cálculo do voucher.', inline: false },
  ]);
  await channel.send({ embeds: [card], files, allowedMentions: { users: [item.streamer.discordId] } });
}

async function handleCreatorDecision(client: Client, i: ButtonInteraction, type: 'LIVE' | 'INFLUENCER' | 'VIEWS', id: string, approved: boolean, reason?: string) {
  if (!i.guildId || !i.guild) return;
  const table = type === 'LIVE' ? 'metric_submissions' : type === 'INFLUENCER' ? 'influencer_posts' : 'view_submissions';
  const pending = await dbResult<any>(supabase.from(table).select('*,streamer:streamers(*)').eq('id', id).eq('status', 'PENDING').maybeSingle());
  if (!pending || (pending.reviewMessageId && pending.reviewMessageId !== i.message.id)) throw new Error('Este envio já foi analisado ou não está disponível.');
  const capCents = creatorCycleCapCents(pending.streamer.level, pending.streamer.creatorType);
  const previousCycleEarningsCents = approved ? await currentCycleEarningsCents(pending.streamerId) : 0;
  let amountCents = 0;
  const item = await dbResult<any>(supabase.from(table).update(dbPayload({ status: approved ? 'APPROVED' : 'REJECTED', reviewerId: i.user.id, reviewReason: approved ? null : reason, reviewedAt: new Date() })).eq('id', id).eq('status', 'PENDING').select('*,streamer:streamers(*)').single());
  if (type === 'LIVE') {
    const calculated = await dbResult<any>(supabase.rpc('recalculate_live_day', { p_streamer_id: item.streamerId, p_live_date: item.liveDate }));
    amountCents = Number(calculated?.amountCents ?? 0);
  } else if (approved && type === 'INFLUENCER') {
    amountCents = influencerPostAmountCents(item.likes, item.comments, item.shares);
    await dbResult(supabase.from(table).update({ calculated_amount_cents: amountCents }).eq('id', id));
  } else if (approved) {
    amountCents = viewsAmountCents(item.views);
    await dbResult(supabase.from(table).update({ calculated_amount_cents: amountCents }).eq('id', id));
  }
  await logCreatorDecision(i.guildId, item.streamerId, type, id, approved, i.user.id, amountCents, item, reason);
  const title = type === 'LIVE' ? 'LIVE' : type === 'INFLUENCER' ? 'POST DE INFLUENCER' : 'VIEWS';
  const userId = item.streamer.discordId;
  const date = item.liveDate ?? item.publishedDate ?? item.contentDate ?? '';
  const amountText = type === 'LIVE' ? (amountCents ? formatBRL(amountCents) : 'R$ 0,00 (dia ainda não atingiu 2h)') : formatBRL(amountCents);
  if (approved) {
    await sendCreatorMetricApprovalDM(client, userId, type, item, amountText);
    const approvedSetting = reviewSettings[type].approved;
    const approvedChannel = await reviewChannel(i.guildId, approvedSetting);
    const { card, files } = approvedCreatorMetric(type, item, amountText, userId);
    await approvedChannel.send({ embeds: [card], files, allowedMentions: { users: [userId] } });
    const currentEarnings = await currentCycleEarningsCents(item.streamerId);
    await notifyCycleCapReached(client, userId, capCents, previousCycleEarningsCents, currentEarnings);
  } else await sendDM(client, userId, `❌ ${title} RECUSAD${type === 'INFLUENCER' ? 'O' : 'A'}`, `Seu registro de ${title.toLowerCase()} do dia ${date} foi recusado.\n**Motivo:** ${reason ?? 'Não informado'}\nVocê pode corrigir o envio e tentar novamente.`);
  await i.update({ embeds: [embed(approved ? `✅ ${title} APROVAD${type === 'INFLUENCER' ? 'O' : 'A'}` : `❌ ${title} RECUSAD${type === 'INFLUENCER' ? 'O' : 'A'}`, `<@${userId}> • ${date}\n**Valor:** ${amountText}${reason ? `\n**Motivo:** ${reason}` : ''}\n**Revisado por:** <@${i.user.id}>`)], components: [] });
  await audit(i.guildId, `${type.toLowerCase()}.${approved ? 'approved' : 'rejected'}`, i.user.id, id, { amountCents, date, reason });
}

async function openTicket(i: ButtonInteraction, type: 'SUPPORT' | 'QUESTIONS') {
  if (!i.guild) return i.reply({ content: 'Use o painel dentro do servidor.', ephemeral: true });
  const open = await dbResult<any>(supabase.from('tickets').select('*').eq('guild_id', i.guild.id).eq('opener_id', i.user.id).eq('status', 'OPEN').limit(1).maybeSingle()); if (open) return i.reply({ content: `Você já tem atendimento aberto: <#${open.channelId}>`, ephemeral: true });
  const settings = await config(i.guild.id); if (typeof settings.ticketCategoryId !== 'string') return i.reply({ content: 'A equipe ainda não configurou a categoria de tickets.', ephemeral: true });
  const permissions: any[] = [{ id: i.guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] }, { id: i.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.AttachFiles] }, { id: i.client.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.ManageChannels, PermissionFlagsBits.AttachFiles] }];
  if (typeof settings.reviewerRoleId === 'string') permissions.push({ id: settings.reviewerRoleId, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory] });
  const channel = await i.guild.channels.create({ name: `ticket-${type === 'SUPPORT' ? 'suporte' : 'duvidas'}-${i.user.username}`.toLowerCase().replace(/[^a-z0-9-]/g, '-').slice(0, 95), type: ChannelType.GuildText, parent: settings.ticketCategoryId, permissionOverwrites: permissions });
  const ticket = await dbResult<any>(supabase.from('tickets').insert(dbPayload({ guildId: i.guild.id, channelId: channel.id, openerId: i.user.id, type })).select('*').single());
  const kind = type === 'SUPPORT' ? 'SUPORTE' : 'DÚVIDAS';
  const logoPath = process.env.ASSET_LOGO_PATH?.trim();
  const logo = logoPath && !logoPath.includes('[INSERIR') && existsSync(resolve(logoPath)) ? resolve(logoPath) : undefined;
  const logoName = logo?.split(/[\\/]/).pop();
  const header = new SectionBuilder().addTextDisplayComponents(new TextDisplayBuilder().setContent(`## ${type === 'SUPPORT' ? '🛠️' : '❔'} CENTRAL DE ${kind}\n**Protocolo:** \`${ticket.id}\`\n**Solicitante:** <@${i.user.id}>\n\nDescreva o que aconteceu com o máximo de detalhes. A equipe continuará o atendimento neste canal privado.`));
  if (logoName) header.setThumbnailAccessory(new ThumbnailBuilder({ media: { url: `attachment://${logoName}` }, description: 'Logo do Estúdio Streamer' }));
  const card = new ContainerBuilder().setAccentColor(0xf5b400)
    .addSectionComponents(header)
    .addSeparatorComponents(new SeparatorBuilder().setDivider(true).setSpacing(2))
    .addTextDisplayComponents(new TextDisplayBuilder().setContent('### Ações do atendimento\nUse os controles abaixo. A transcrição completa será enviada ao canal de logs quando o ticket for encerrado.'))
    .addSectionComponents(new SectionBuilder().addTextDisplayComponents(new TextDisplayBuilder().setContent('Atribua o atendimento a você.')).setButtonAccessory(button('ticket:claim', 'Assumir', ButtonStyle.Primary, '🙋')))
    .addSectionComponents(new SectionBuilder().addTextDisplayComponents(new TextDisplayBuilder().setContent('Inclua outra pessoa neste canal.')).setButtonAccessory(button('ticket:add', 'Adicionar membro', ButtonStyle.Secondary, '➕')))
    .addSectionComponents(new SectionBuilder().addTextDisplayComponents(new TextDisplayBuilder().setContent('Finalize e registre esta conversa.')).setButtonAccessory(button('ticket:close', 'Fechar ticket', ButtonStyle.Danger, '🔒')))
    .addSeparatorComponents(new SeparatorBuilder().setDivider(true).setSpacing(1))
    .addTextDisplayComponents(new TextDisplayBuilder().setContent('-# ESTÚDIO STREAMER  ·  DISTRITO RP'));
  await channel.send({ components: [card], ...(logo && logoName ? { files: [new AttachmentBuilder(logo, { name: logoName })] } : {}), flags: MessageFlags.IsComponentsV2, allowedMentions: { users: [i.user.id] } });
  await i.reply({ content: `Atendimento criado: ${channel}`, ephemeral: true }); await audit(i.guild.id, `ticket.opened.${ticket.type.toLowerCase()}`, i.user.id, channel.id, { ticketId: ticket.id, openerId: i.user.id, type: ticket.type, channelId: channel.id });
}
async function handleTicket(i: ButtonInteraction) {
  if (!i.guild || !i.channel || i.channel.type !== ChannelType.GuildText) return i.reply({ content: 'Este botão é para ser usado dentro de um ticket.', ephemeral: true });
  const ticket = await dbResult<any>(supabase.from('tickets').select('*').eq('channel_id', i.channel.id).maybeSingle()); if (!ticket || ticket.status !== 'OPEN') return i.reply({ content: 'Ticket indisponível ou fechado.', ephemeral: true });
  if (i.customId === 'ticket:claim') { if (!await isReviewer(i)) return i.reply({ content: 'Somente a equipe pode assumir o ticket.', ephemeral: true }); await dbResult(supabase.from('tickets').update({ claimed_by_id: i.user.id }).eq('id', ticket.id)); await audit(i.guild.id, 'ticket.claimed', i.user.id, ticket.id, { channelId: i.channel.id, openerId: ticket.openerId, type: ticket.type }); return i.reply({ embeds: [embed('🙋 ATENDIMENTO ASSUMIDO', `<@${i.user.id}> assumiu o ticket de <@${ticket.openerId}>.\n**Tipo:** ${ticket.type === 'SUPPORT' ? 'Suporte' : 'Dúvidas'}\n**Canal:** <#${i.channel.id}>`)] }); }
  if (i.customId === 'ticket:add') { if (!await isReviewer(i)) return i.reply({ content: 'Somente a equipe pode adicionar pessoas.', ephemeral: true }); return i.showModal(makeModal('ticket:add-member', 'ADICIONAR MEMBRO', [short('id', 'ID Discord do membro')])); }
  if (i.user.id !== ticket.openerId && !await isReviewer(i)) return i.reply({ content: 'Só a pessoa que abriu o ticket ou a equipe pode fechar.', ephemeral: true });
  await i.deferReply({ ephemeral: true }); const transcript = await makeTranscript(i.channel);
  const logId = (await config(i.guild.id)).ticketLogChannelId;
  if (typeof logId === 'string') {
    const log = await i.client.channels.fetch(logId).catch(() => null);
    if (log?.isTextBased() && !log.isDMBased()) {
      const closedAt = Math.floor(Date.now() / 1000);
      const card = embed('🔒 ATENDIMENTO FINALIZADO', `**Protocolo**\n\`${ticket.id}\`\n\n**Solicitante**\n<@${ticket.openerId}>\n\n**Atendente**\n${ticket.claimedById ? `<@${ticket.claimedById}>` : 'Não atribuído'}\n\n**Tipo**\n${ticket.type === 'SUPPORT' ? '🛠️ Suporte' : '❔ Dúvidas'}\n\n**Conversa**\n${transcript.messageCount} mensagens • encerrado por <@${i.user.id}> em <t:${closedAt}:f>\n\n📥 A transcrição integral está anexada em TXT para baixar.`);
      const logMessage = await log.send({ embeds: [card], files: [{ attachment: Buffer.from(transcript.text, 'utf8'), name: `${i.channel.name}-conversa-completa.txt` }], allowedMentions: { parse: [] } });
      const transcriptUrl = logMessage.attachments.first()?.url;
      if (transcriptUrl) await logMessage.edit({ embeds: [card.setDescription(`${card.data.description}\n\n[⬇️ Baixar a conversa completa (.txt)](${transcriptUrl})`)] }).catch(error => console.error('Não consegui inserir o link direto da transcrição no cartão:', error));
    }
  }
  await dbResult(supabase.from('tickets').update(dbPayload({ status: 'CLOSED', closedAt: new Date() })).eq('id', ticket.id)); await audit(i.guild.id, 'ticket.closed', i.user.id, ticket.id, { channelId: i.channel.id, openerId: ticket.openerId, claimedById: ticket.claimedById, type: ticket.type, transcriptMessages: transcript.messageCount }); await i.editReply('Ticket fechado. A transcrição completa e os dados do atendimento foram enviados ao canal de logs.');
  await i.channel.send({ embeds: [embed('🔒 TICKET ENCERRADO', 'Este canal será removido em alguns segundos.')] }); setTimeout(() => i.channel?.delete('Ticket encerrado').catch(() => undefined), 7_000);
}

async function makeTranscript(channel: import('discord.js').TextChannel): Promise<{ text: string; messageCount: number }> {
  const messages = new Map<string, import('discord.js').Message>(); let before: string | undefined;
  while (true) {
    const page = await channel.messages.fetch({ limit: 100, ...(before ? { before } : {}) });
    for (const [id, message] of page) messages.set(id, message);
    if (page.size < 100) break;
    before = page.last()?.id;
    if (!before) break;
  }
  const chronological = [...messages.values()].sort((a, b) => a.createdTimestamp - b.createdTimestamp);
  const text = `TRANSCRIÇÃO DO TICKET #${channel.name}\n${chronological.length} mensagens • exportada em ${new Date().toISOString()}\n\n${chronological.map(message => {
    const body = [`[${message.createdAt.toISOString()}] ${message.author.tag} (${message.author.id})`, message.content || '[sem texto]', ...message.embeds.flatMap(item => [item.title ? `Embed: ${item.title}` : '', item.description ?? '', ...item.fields.map(field => `${field.name}: ${field.value}`)].filter(Boolean)), ...[...message.attachments.values()].map(file => `Anexo: ${file.name ?? 'arquivo'} — ${file.url}`)];
    return body.join('\n');
  }).join('\n\n────────────────────────────────────────\n\n')}`;
  return { text, messageCount: chronological.length };
}
async function handleButton(client: Client, i: ButtonInteraction) {
  if (i.customId === 'form:start') return startForm(i);
  if (i.customId === 'live:start') return i.showModal(makeModal('live:submit', 'ESTOU ON • DISTRITO RP', [short('name', 'Nome de streamer'), short('city', 'ID na cidade'), short('link', 'Link da live'), short('title', 'Título da live')]));
  if (i.customId === 'live:stop') { if (!i.guildId) return i.reply({ content: 'Use dentro do servidor.', ephemeral: true }); const live = await finishLive(i.guildId, i.user.id); await i.reply({ content: `Live encerrada. Duração para conferência: **${Math.floor(live.durationMinutes! / 60)}h ${live.durationMinutes! % 60}min**. Registre as métricas pelo painel.`, ephemeral: true }); return audit(i.guildId, 'live.ended', i.user.id, live.id); }
  if (i.customId === 'metric:start') return i.showModal(earningModal('LIVE'));
  if (i.customId === 'influencer:start') return i.showModal(earningModal('INFLUENCER'));
  if (i.customId === 'views:start') return i.showModal(earningModal('VIEWS'));
  if (i.customId.startsWith('earning:live:proof:')) {
    const draftId = i.customId.split(':').at(-1)!;
    const streamer = i.guildId ? await creatorProfile(i.guildId, i.user.id) : null;
    const draft = streamer && await dbResult<any>(supabase.from('creator_submission_drafts').select('*').eq('id', draftId).eq('streamer_id', streamer.id).eq('submission_type', 'LIVE').gt('expires_at', new Date().toISOString()).maybeSingle());
    if (!draft) return i.reply({ content: 'Este formulário expirou. Inicie um novo registro pelo painel.', ephemeral: true });
    return i.showModal(liveDetailsModal(draftId));
  }
  if (i.customId.startsWith('earning:proof:')) {
    const [, , type, id] = i.customId.split(':');
    const draft = await dbResult<any>(supabase.from('creator_submission_drafts').select('*').eq('id', id).eq('streamer_id', (await creatorProfile(i.guildId!, i.user.id))?.id ?? '').gt('expires_at', new Date().toISOString()).maybeSingle());
    if (!draft || draft.submissionType !== type) return i.reply({ content: 'Este formulário expirou. Inicie um novo registro pelo painel.', ephemeral: true });
    return i.showModal(earningProofModal(type!, id!));
  }
  if (i.customId === 'absence:start') return i.showModal(makeModal('absence:submit', 'REGISTRAR AUSÊNCIA', [para('reason', 'Motivo da ausência'), short('return', 'Retorno previsto DD/MM/AAAA')]));
  if (['request:CAM', 'request:DV', 'request:BONUS'].includes(i.customId)) { const type = i.customId.slice('request:'.length); return i.showModal(makeModal(`request:submit:${type}`, `SOLICITAR ${type}`, [type === 'BONUS' ? para('reason', 'Descreva a bonificação') : short('reason', `Motivo do pedido ${type}`)])); }
  if (i.customId === 'ticket:SUPPORT' || i.customId === 'ticket:QUESTIONS') return openTicket(i, i.customId.endsWith('SUPPORT') ? 'SUPPORT' : 'QUESTIONS');
  if (i.customId.startsWith('ticket:')) return handleTicket(i);
  if (i.customId === 'ranking:show') return showRanking(i);
  if (i.customId.startsWith('form:approve:') || i.customId.startsWith('form:reject:')) {
    if (!await isReviewer(i)) return i.reply({ content: 'Apenas a equipe avaliadora pode decidir.', ephemeral: true });
    const [, action, userId, selectedLevel] = i.customId.split(':'); if (action === 'reject') return i.showModal(makeModal(`form:reject:${userId}`, 'NEGAR FORMULÁRIO', [para('reason', 'Motivo enviado ao candidato')]));
    if (selectedLevel === 'INFLUENCER') {
      const pending = await dbResult<any>(supabase.from('applications').select('*').eq('guild_id', i.guildId!).eq('applicant_id', userId!).eq('status', 'PENDING').order('submitted_at', { ascending: false }).limit(1).maybeSingle());
      if (!pending || pending.reviewMessageId !== i.message.id) return i.reply({ content: 'Este formulário já foi analisado.', ephemeral: true });
      const answers = Array.isArray(pending.answers) ? pending.answers : [];
      const displayName = typeof answers[6] === 'string' ? answers[6] : typeof answers[0] === 'string' ? answers[0] : 'Influencer';
      const profession = typeof answers[7] === 'string' ? answers[7] : '';
      const cityId = typeof answers[5] === 'string' ? answers[5] : '';
      const nickname = /^\d+$/.test(cityId.trim()) ? `${displayName} | ${cityId.trim()}` : displayName;
      await i.deferUpdate();
      const member = await i.client.guilds.fetch(i.guildId!).then(g => g.members.fetch(userId!));
      await applyConfiguredInfluencerRole(member, displayName, cityId);
      const application = await decideApplication(i.guildId!, userId!, i.user.id, true, undefined, undefined, 'INFLUENCER');
      const notices = await Promise.allSettled([sendFormDecisionDM(client, userId!, true, `Parabéns! Você foi aprovado na categoria **Influencer**. Seu apelido no servidor foi atualizado para **${nickname}**. Registre seus posts pelo fluxo Influencer no painel de métricas.`), sendFormApprovalAnnouncement(client, i.guildId!, userId!, displayName, profession, 'Influencer', '')]);
      await i.message.delete().catch(() => undefined);
      await i.followUp({ content: `Formulário de <@${userId}> aprovado na categoria **Influencer**.`, ephemeral: true });
      return audit(i.guildId!, 'application.approved', i.user.id, application.id, { category: 'INFLUENCER', notificationsFailed: notices.filter(result => result.status === 'rejected').length });
    }
    const level = selectedLevel as StreamerLevel;
    if (!['LEVEL_1', 'LEVEL_2', 'LEVEL_3', 'LEVEL_4'].includes(level)) return i.reply({ content: 'Selecione o botão do nível que a equipe aprovou.', ephemeral: true });
    const pending = await dbResult<any>(supabase.from('applications').select('*').eq('guild_id', i.guildId!).eq('applicant_id', userId!).eq('status', 'PENDING').order('submitted_at', { ascending: false }).limit(1).maybeSingle()); if (!pending || pending.reviewMessageId !== i.message.id) return i.reply({ content: 'Este formulário já foi analisado.', ephemeral: true });
    const answers = Array.isArray(pending.answers) ? pending.answers : [];
    // Legacy pending forms have 11 answers; new forms have 13, with the character name at index 6.
    const displayName = answers.length >= questions.length && typeof answers[6] === 'string' ? answers[6] : typeof answers[0] === 'string' ? answers[0] : 'Streamer';
    const profession = answers.length >= questions.length && typeof answers[7] === 'string' ? answers[7] : '';
    const cityId = typeof answers[5] === 'string' ? answers[5] : '';
    const nickname = /^\d+$/.test(cityId.trim()) ? `${displayName} | ${cityId.trim()}` : displayName;
    const member = await i.client.guilds.fetch(i.guildId!).then(g => g.members.fetch(userId!));
    await i.deferUpdate();
    await applyConfiguredStreamerRole(member, level, displayName, cityId);
    const application = await decideApplication(i.guildId!, userId!, i.user.id, true, undefined, level);
    const category = ['LEVEL_1', 'LEVEL_2'].includes(level) ? 'Streamer Iniciante' : 'Criador de Conteúdo Veterano';
    const notices = await Promise.allSettled([
      sendFormDecisionDM(client, userId!, true, `Parabéns! Você foi aprovado como **${category} • ${level.replace('_', ' ')}**. Seu apelido no servidor foi atualizado para **${nickname}**. Acompanhe o painel de métricas para registrar suas lives e metas.`),
      sendFormApprovalAnnouncement(client, i.guildId!, userId!, displayName, profession, category, level),
    ]);
    const failed = notices.filter(result => result.status === 'rejected');
    if (failed.length) console.error('Falha ao enviar anúncio/DM de aprovação:', failed.map(result => result.status === 'rejected' ? result.reason : null));
    await i.message.delete().catch(error => console.error('Não consegui remover o formulário decidido da fila:', error));
    await i.followUp({ content: `Formulário de <@${userId}> aprovado como **${level.replace('_', ' ')}**. O anúncio foi ${notices[1]?.status === 'fulfilled' ? 'publicado na área de aprovados' : 'enviado com falha; confira o canal configurado'}.`, ephemeral: true });
    return audit(i.guildId!, 'application.approved', i.user.id, application.id, { level, category, announcementChannelId: DEFAULT_FORM_APPROVED_CHANNEL_ID, generalRoleId: process.env.ROLE_STREAMER_GENERAL_ID?.trim() || DEFAULT_GENERAL_STREAMER_ROLE_ID, notificationsFailed: failed.length });
  }
  if (i.customId.startsWith('creator:approve:') || i.customId.startsWith('creator:reject:')) {
    if (!await isReviewer(i)) return i.reply({ content: 'Apenas a equipe avaliadora pode decidir.', ephemeral: true });
    const [, action, type, id] = i.customId.split(':');
    if (action === 'reject') return i.showModal(makeModal(`creator:reject:${type}:${id}`, 'RECUSAR REGISTRO', [para('reason', 'Motivo enviado ao criador')]));
    return handleCreatorDecision(client, i, type as 'LIVE' | 'INFLUENCER' | 'VIEWS', id!, true);
  }
  if (i.customId.startsWith('metric:approve:') || i.customId.startsWith('metric:reject:')) {
    if (!await isReviewer(i)) return i.reply({ content: 'Apenas a equipe avaliadora pode decidir.', ephemeral: true });
    const [, action, id] = i.customId.split(':');
    if (action === 'reject') return i.showModal(makeModal(`metric:reject:${id}`, 'RECUSAR MÉTRICA', [para('reason', 'Motivo enviado ao streamer')]));
    const pending = await dbResult<any>(supabase.from('metric_submissions').select('*').eq('id', id).eq('status', 'PENDING').maybeSingle());
    if (!pending || pending.reviewMessageId !== i.message.id) return i.reply({ content: 'Esta métrica já foi analisada.', ephemeral: true });
    const streamerProfile = await dbResult<any>(supabase.from('streamers').select('level,creator_type').eq('id', pending.streamerId).maybeSingle());
    const capCents = creatorCycleCapCents(streamerProfile?.level, streamerProfile?.creatorType);
    const previousCycleEarningsCents = await currentCycleEarningsCents(pending.streamerId);
    const item = await decideMetric(id!, i.user.id, true);
    if (!item.liveDate) { const date = DateTime.fromJSDate(new Date(item.submittedAt)).setZone(env.TIMEZONE).toFormat('yyyy-LL-dd'); await dbResult(supabase.from('metric_submissions').update({ live_date: date }).eq('id', item.id)); item.liveDate = date; }
    const daily = await dbResult<any>(supabase.rpc('recalculate_live_day', { p_streamer_id: item.streamerId, p_live_date: item.liveDate }));
    const amountText = Number(daily?.amountCents ?? 0) > 0 ? formatBRL(Number(daily.amountCents)) : 'R$ 0,00 (dia ainda não atingiu 2h)';
    await sendCreatorMetricApprovalDM(client, item.streamer.discordId, 'LIVE', item, amountText);
    await sendApprovedMetric(client, i.guildId!, item, amountText);
    await notifyCycleCapReached(client, item.streamer.discordId, capCents, previousCycleEarningsCents, await currentCycleEarningsCents(item.streamerId));
    await i.update({ embeds: [embed('✅ MÉTRICA APROVADA', `<@${item.streamer.discordId}> • ${item.durationMinutes} minutos por <@${i.user.id}>`)], components: [] });
    return audit(i.guildId!, 'metric.approved', i.user.id, item.id);
  }
  if (i.customId.startsWith('request:approve:') || i.customId.startsWith('request:reject:')) {
    if (!await isReviewer(i)) return i.reply({ content: 'Apenas a equipe avaliadora pode decidir.', ephemeral: true }); const [, action, id] = i.customId.split(':');
    if (action === 'reject') return i.showModal(makeModal(`request:reject:${id}`, 'NEGAR SOLICITAÇÃO', [para('reason', 'Motivo enviado ao streamer')]));
    return resolveRequest(client, i, id!, true);
  }
}

async function resolveRequest(client: Client, i: ButtonInteraction, id: string, approve: boolean, reason?: string) {
  if (!i.guild) return;
  const request = await dbResult<any>(supabase.from('staff_requests').select('*,streamer:streamers(*)').eq('id', id).eq('status', 'PENDING').maybeSingle());
  if (!request || request.reviewMessageId !== i.message.id) return i.reply({ content: 'Esta solicitação já foi analisada.', ephemeral: true });

  let voucherDetails: { cycle: string; eligibleMinutes: number; requiredMinutes: number; level: string } | undefined;
  let bonusRoleId: string | undefined;
  if (approve && request.type === 'BONUS') {
    const requiredMinutes = voucherMinimumMinutes(request.streamer.level);
    if (!requiredMinutes) return i.reply({ content: 'Não é possível aprovar o voucher: o perfil não tem Level 1, 2, 3 ou 4 aprovado.', ephemeral: true });
    const cycle = bounds('month'); const eligibleMinutes = await voucherEligibleMinutes(request.streamerId, cycle.from, cycle.until);
    if (eligibleMinutes < requiredMinutes) return i.reply({ content: `Não é possível aprovar ainda. Este nível exige ${durationLabel(requiredMinutes)} elegíveis no mês; há ${durationLabel(eligibleMinutes)}.`, ephemeral: true });
    const alreadyAwarded = await dbResult<any>(supabase.from('staff_requests').select('id').eq('streamer_id', request.streamerId).eq('type', 'BONUS').eq('status', 'APPROVED').gte('reviewed_at', cycle.from.toISOString()).lt('reviewed_at', cycle.until.toISOString()).neq('id', id).limit(1).maybeSingle());
    if (alreadyAwarded) return i.reply({ content: 'Este criador já teve um pedido de voucher aprovado neste ciclo mensal.', ephemeral: true });
    const settings = await config(i.guild.id); const configured = process.env.ROLE_BONUS_ID?.trim() || (typeof settings.bonusRoleId === 'string' ? settings.bonusRoleId : '');
    bonusRoleId = !configured || configured === PREVIOUS_VOUCHER_ROLE_ID ? DEFAULT_VOUCHER_ROLE_ID : configured;
    const role = await i.guild.roles.fetch(bonusRoleId).catch(() => null);
    if (!role) return i.reply({ content: `O cargo de voucher ${bonusRoleId} não foi encontrado. Corrija ROLE_BONUS_ID ou use /config cargo antes de aprovar.`, ephemeral: true });
    const member = await i.guild.members.fetch(request.streamer.discordId).catch(() => null);
    if (!member) return i.reply({ content: 'Não encontrei o criador no servidor; não aprovei a solicitação.', ephemeral: true });
    await member.roles.add(role, 'Pedido de voucher elegível aprovado pela staff');
    voucherDetails = { cycle: DateTime.now().setZone(env.TIMEZONE).toFormat('yyyy-LL'), eligibleMinutes, requiredMinutes, level: request.streamer.level };
  }

  const done = await dbResult<any>(supabase.from('staff_requests').update(dbPayload({ status: approve ? 'APPROVED' : 'REJECTED', reviewerId: i.user.id, reviewReason: reason, reviewedAt: new Date() })).eq('id', id).select('*').single());
  if (approve && request.type !== 'BONUS') { const key = `${request.type.toLowerCase()}RoleId`, role = (await config(i.guild.id))[key]; if (typeof role === 'string') await i.guild.members.fetch(request.streamer.discordId).then(member => member.roles.add(role)).catch(() => undefined); }
  const approvedBody = voucherDetails
    ? `Sua solicitação de voucher foi aprovada pela equipe. O cargo <@&${bonusRoleId}> foi aplicado.\n**Nível:** ${voucherDetails.level.replace('_', ' ')}\n**Ciclo:** ${voucherDetails.cycle}\n**Horas elegíveis:** ${durationLabel(voucherDetails.eligibleMinutes)} / ${durationLabel(voucherDetails.requiredMinutes)}.\n\nAs horas excedentes continuam contando integralmente no ranking do site. A equipe confirmará o valor dentro do limite da sua categoria.`
    : `Sua solicitação ${request.type} foi aprovada.`;
  await sendDM(client, request.streamer.discordId, approve ? (request.type === 'BONUS' ? '🧧 VOUCHER APROVADO' : '✅ SOLICITAÇÃO APROVADA') : '❌ SOLICITAÇÃO NEGADA', approve ? approvedBody : `Sua solicitação ${request.type} foi negada.\nMotivo: ${reason}`);
  await i.update({ embeds: [embed(approve ? (request.type === 'BONUS' ? '🧧 PEDIDO DE VOUCHER APROVADO' : '✅ SOLICITAÇÃO APROVADA') : '❌ SOLICITAÇÃO NEGADA', `Solicitante: <@${request.streamer.discordId}>\nResponsável: <@${i.user.id}>${voucherDetails ? `\nNível: **${voucherDetails.level.replace('_', ' ')}**\nHoras elegíveis: **${durationLabel(voucherDetails.eligibleMinutes)} / ${durationLabel(voucherDetails.requiredMinutes)}**\nCargo aplicado: <@&${bonusRoleId}>` : ''}${reason ? `\nMotivo: ${reason}` : ''}`)], components: [] });
  await audit(i.guild.id, `request.${request.type}.${approve ? 'approved' : 'rejected'}`, i.user.id, done.id, voucherDetails);
}

function platformFromUrl(link: string) {
  const host = new URL(link).hostname.toLowerCase().replace(/^www\./, '');
  if (host === 'tiktok.com' || host.endsWith('.tiktok.com')) return 'TikTok';
  if (host === 'youtube.com' || host === 'youtu.be' || host.endsWith('.youtube.com')) return 'YouTube';
  if (host === 'twitch.tv' || host.endsWith('.twitch.tv')) return 'Twitch';
  if (host === 'kick.com' || host.endsWith('.kick.com')) return 'Kick';
  if (host === 'instagram.com' || host.endsWith('.instagram.com')) return 'Instagram';
  return host;
}

async function submitCreatorRecord(client: Client, i: ModalSubmitInteraction, guildId: string, type: 'LIVE' | 'INFLUENCER' | 'VIEWS', streamer: any, payload: Record<string, any>, uploaded: any) {
  const isImage = uploaded && (uploaded.contentType?.startsWith('image/') || /\.(png|jpe?g|gif|webp|bmp|avif)$/i.test(uploaded.name));
  if (!uploaded || !isImage) return i.reply({ content: 'Anexe uma foto/print no campo **Comprovante** do formulário.', ephemeral: true });
  await i.deferReply({ ephemeral: true });
  const response = await fetch(uploaded.url);
  if (!response.ok) throw new Error('Não consegui acessar o comprovante. Reabra o formulário e tente novamente.');
  const file = Buffer.from(await response.arrayBuffer());
  if (file.length > 10 * 1024 * 1024) throw new Error('O print precisa ter no máximo 10 MB.');
  const safeName = (uploaded.name || 'comprovante.png').replace(/[^a-zA-Z0-9._-]/g, '_');
  const platform = typeof payload.platform === 'string' && payload.platform.trim() ? payload.platform.trim() : platformFromUrl(payload.link);
  const recordPayload: Record<string, unknown> = { streamerId: streamer.id, platform, proofUrl: uploaded.url, submittedById: i.user.id };
  let table: string, title: string, details: string;
  if (type === 'LIVE') {
    table = 'metric_submissions'; title = 'LIVE • AGUARDANDO APROVAÇÃO';
    Object.assign(recordPayload, { displayName: streamer.displayName, cityId: streamer.cityId, liveDate: payload.date, startTime: payload.startTime, endTime: payload.endTime, durationMinutes: payload.durationMinutes, averageViewers: payload.averageViewers, totalViews: payload.totalViews, liveLink: payload.link });
    details = `**Data:** ${payload.date}\n**Início:** ${payload.startTime} • **Finalização:** ${payload.endTime}\n**Horas de live:** ${Math.floor(payload.durationMinutes / 60)}h ${payload.durationMinutes % 60}min\n**Média de espectadores:** ${payload.averageViewers} • **Visualizações:** ${Number(payload.totalViews).toLocaleString('pt-BR')}\n**Plataforma:** ${platform}\n[ Abrir live ](${payload.link})`;
  } else if (type === 'INFLUENCER') {
    table = 'influencer_posts'; title = 'POST INFLUENCER • AGUARDANDO APROVAÇÃO';
    Object.assign(recordPayload, { publishedDate: payload.date, postLink: payload.link, likes: payload.likes, comments: payload.comments, shares: payload.shares });
    details = `**Data publicada:** ${payload.date}\n**Curtidas:** ${payload.likes} • **Comentários:** ${payload.comments} • **Reposts:** ${payload.shares}\n**Plataforma:** ${platform}\n[ Abrir post ](${payload.link})`;
  } else {
    table = 'view_submissions'; title = 'VIEWS • AGUARDANDO APROVAÇÃO';
    Object.assign(recordPayload, { contentDate: payload.date, contentLink: payload.link, views: payload.views });
    details = `**Data:** ${payload.date}\n**Visualizações:** ${Number(payload.views).toLocaleString('pt-BR')}\n**Plataforma:** ${platform}\n[ Abrir conteúdo ](${payload.link})`;
  }
  let record: any;
  try { record = await dbResult<any>(supabase.from(table).insert(dbPayload(recordPayload)).select('*').single()); }
  catch (error) {
    if (type === 'INFLUENCER' && String(error).includes('23505')) return i.editReply('Já existe um post pendente ou aprovado nessa data de publicação. Cada criador pode enviar um por dia.');
    throw error;
  }
  let reviewMessageSent = false;
  try {
    // A fila de revisão só é criada depois que as duas etapas e o anexo obrigatório foram recebidos.
    const channel = await reviewChannel(guildId, reviewSettings[type].review);
    const review = await channel.send({ embeds: [embed(`📨 ${title}`, `**Criador:** <@${i.user.id}>\n**Perfil:** ${streamer.displayName ?? i.user.username} • ID ${streamer.cityId ?? '—'}\n${details}\n\n**Comprovante anexado para conferência da equipe.**`).setImage(`attachment://${safeName}`)], files: [new AttachmentBuilder(file, { name: safeName })], components: [new ActionRowBuilder<any>().addComponents(button(`creator:approve:${type}:${record.id}`, 'Aprovar', ButtonStyle.Success, '✅'), button(`creator:reject:${type}:${record.id}`, 'Recusar', ButtonStyle.Danger, '✖️'))], allowedMentions: { users: [] } });
    reviewMessageSent = true;
    await dbResult(supabase.from(table).update(dbPayload({ reviewMessageId: review.id, proofUrl: review.attachments.first()?.url ?? uploaded.url })).eq('id', record.id));
  } catch (error) {
    console.error(`Falha ao encaminhar ${type} ${record.id} para a equipe:`, error);
    // Não deixa um pendente invisível; o rascunho da etapa 1 continua disponível para tentar a etapa final novamente.
    if (!reviewMessageSent) await dbResult(supabase.from(table).delete().eq('id', record.id)).catch(() => undefined);
    throw new Error(`Não consegui concluir o encaminhamento para aprovação (${reviewSettings[type].reviewEnv}; protocolo ${record.id}). O envio não foi perdido: reabra a etapa do comprovante pelo botão e tente novamente após a equipe conferir o canal e as permissões.`);
  }
  await audit(guildId, `${type.toLowerCase()}.submitted`, i.user.id, record.id, { platform, date: payload.date });
  return i.editReply(`✅ Comprovante encaminhado à fila de aprovação de ${type === 'LIVE' ? 'lives' : type === 'INFLUENCER' ? 'Influencer' : 'views'}.`);
}

async function handleModal(client: Client, i: ModalSubmitInteraction) {
  if (!i.guildId || !i.guild) return i.reply({ content: 'Este fluxo precisa ser aberto no servidor.', ephemeral: true }); const guildId = i.guildId;
  if (i.customId === 'live:submit') {
    const link = validHttpUrl(i.fields.getTextInputValue('link')); if (!link) return i.reply({ content: 'Informe um link http(s) válido.', ephemeral: true });
    await i.deferReply({ ephemeral: true });
    const settings = await config(guildId);
    // O ID indicado no .env é o destino padrão solicitado; /config canal segue como fallback.
    const target = process.env.CHANNEL_LIVE_ANNOUNCEMENTS_ID?.trim()
      || (typeof settings.liveAnnouncementsChannelId === 'string' ? settings.liveAnnouncementsChannelId : '')
      || DEFAULT_LIVE_ANNOUNCEMENTS_CHANNEL_ID;
    if (!target) return i.editReply('Live não registrada: configure o canal de anúncios Estou On pelo ID 1579548716472475851 ou use /config canal.');
    const channel = await client.channels.fetch(target).catch(() => null);
    if (!channel?.isTextBased() || channel.isDMBased()) return i.editReply(`Live não registrada: o canal de anúncios ${target} não foi encontrado ou não é um canal de texto acessível pelo bot.`);
    const result = await openLive(guildId, i.user.id, i.fields.getTextInputValue('name'), i.fields.getTextInputValue('city'), i.fields.getTextInputValue('title'), link);
    try {
      const bannerPath = resolve('assets/banner-streamers-oficial.png');
      const platform = new URL(result.live.link).hostname.replace(/^www\./, '');
      const card = new ContainerBuilder()
        .setAccentColor(0xf5b400)
        .addMediaGalleryComponents(new MediaGalleryBuilder().addItems(
          new MediaGalleryItemBuilder().setURL('attachment://distrito-streamers-banner.png').setDescription('Distrito Streamers'),
        ))
        .addSectionComponents(new SectionBuilder()
          .addTextDisplayComponents(new TextDisplayBuilder().setContent(`## 🔴 AO VIVO AGORA\n### ${result.live.title.slice(0, 180)}`))
          .setThumbnailAccessory(new ThumbnailBuilder({ media: { url: i.user.displayAvatarURL() }, description: `Avatar de ${result.streamer.displayName}` })))
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(`🟣 <@${i.user.id}> começou uma transmissão na **${platform}**.\n🎮 **Streamer:** ${result.streamer.displayName}  ·  **ID na cidade:** ${result.streamer.cityId}\n🕒 Começou <t:${Math.floor(new Date(result.live.startedAt).getTime() / 1000)}:R>.`))
        .addSeparatorComponents(new SeparatorBuilder().setDivider(true))
        .addSectionComponents(new SectionBuilder()
          .addTextDisplayComponents(new TextDisplayBuilder().setContent('Acompanhe a live agora pelo canal oficial do criador.'))
          .setButtonAccessory(linkButton(result.live.link, 'Assistir agora', '▶️')))
        .addTextDisplayComponents(new TextDisplayBuilder().setContent('*ESTÚDIO STREAMER  ·  DISTRITO RP*'));
      const message = await channel.send({
        components: [card],
        files: [new AttachmentBuilder(bannerPath, { name: 'distrito-streamers-banner.png' })],
        flags: MessageFlags.IsComponentsV2,
        allowedMentions: { users: [i.user.id] },
      });
      await dbResult(supabase.from('live_sessions').update(dbPayload({ announcementChannelId: message.channelId, announcementMessageId: message.id })).eq('id', result.live.id));
    } catch (error) {
      console.error(`Falha ao publicar a live ${result.live.id} no canal ${target}:`, error);
      await audit(guildId, 'live.discord_announcement_failed', i.user.id, result.live.id, { channelId: target });
      return i.editReply('A live foi registrada no site, mas o bot não conseguiu publicar no Discord. Confira as permissões de enviar mensagens e embeds no canal de anúncios.');
    }
    await audit(guildId, 'live.started', i.user.id, result.live.id);
    return i.editReply(`🔴 Live registrada no site e anunciada em <#${target}> com o botão **Abrir transmissão**.`);
  }
  if (['earning:live', 'earning:influencer', 'earning:views'].includes(i.customId)) {
    const type = i.customId.split(':').at(-1)!.toUpperCase() as 'LIVE' | 'INFLUENCER' | 'VIEWS';
    const streamer = await creatorProfile(guildId, i.user.id);
    if (!streamer) return i.reply({ content: await explainMissingCreatorProfile(guildId, i.user.id), ephemeral: true });
    if (type === 'LIVE' && streamer.creatorType !== 'STREAMER') return i.reply({ content: 'Este fluxo de lives é exclusivo da categoria Streamer.', ephemeral: true });
    if (type === 'INFLUENCER' && streamer.creatorType !== 'INFLUENCER') return i.reply({ content: 'Este fluxo de posts é exclusivo da categoria Influencer.', ephemeral: true });
    if (type === 'LIVE') {
      const dateTime = /^(.*?)\s+(\d{2}:\d{2})$/.exec(i.fields.getTextInputValue('dateTime').trim());
      const date = dateTime ? parseCreatorDate(dateTime[1]!) : null;
      const startTime = dateTime?.[2] ?? '';
      if (!date || !isValidClockTime(startTime)) return i.reply({ content: 'Informe a data e o início juntos. Exemplo: 17/12/2026 19:30.', ephemeral: true });
      const endAndDuration = /^(\d{2}:\d{2})\s*[,/;]\s*(\d{1,9}:\d{2})$/.exec(i.fields.getTextInputValue('endDuration').trim());
      const endTime = endAndDuration?.[1] ?? '';
      const enteredDuration = endAndDuration ? parseDuration(endAndDuration[2]!) : null;
      const audienceAndViews = /^(\d+)\s*[,/;]\s*(\d+)$/.exec(i.fields.getTextInputValue('audienceViews').trim());
      const viewers = audienceAndViews ? nonNegative(audienceAndViews[1]!) : null;
      const views = audienceAndViews ? nonNegative(audienceAndViews[2]!) : null;
      const link = validHttpUrl(i.fields.getTextInputValue('link'));
      if (!isValidClockTime(endTime) || !enteredDuration || viewers === null || views === null || !link) return i.reply({ content: 'Confira finalização e duração (ex.: 22:00, 02:30), média e visualizações (ex.: 15, 8500) e link da live.', ephemeral: true });
      const toMinutes = (clock: string) => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3, 5));
      let durationMinutes = toMinutes(endTime) - toMinutes(startTime);
      if (durationMinutes < 0) durationMinutes += 24 * 60; // Live que terminou depois da meia-noite.
      if (durationMinutes === 0) return i.reply({ content: 'O horário de finalização precisa ser diferente do início.', ephemeral: true });
      if (enteredDuration !== durationMinutes) return i.reply({ content: `A duração informada não bate com os horários. Entre ${startTime} e ${endTime}, a live durou ${Math.floor(durationMinutes / 60)}h ${durationMinutes % 60}min.`, ephemeral: true });
      const payload = { date, startTime, endTime, durationMinutes, averageViewers: viewers, totalViews: views, link };
      const uploaded = i.fields.getUploadedFiles('proof', true).first();
      return submitCreatorRecord(client, i, guildId, type, streamer, payload, uploaded);
    }
    const date = parseCreatorDate(i.fields.getTextInputValue('date'));
    if (!date) return i.reply({ content: 'Data inválida. Use DD/MM/AAAA ou YYYY-MM-DD.', ephemeral: true });
    let payload: Record<string, any> = { date };
    if (type === 'INFLUENCER') {
      const link = validHttpUrl(i.fields.getTextInputValue('link'));
      if (!link) return i.reply({ content: 'Informe um link http(s) válido.', ephemeral: true });
      const engagement = /^(\d+)\s*[,/]\s*(\d+)\s*[,/]\s*(\d+)$/.exec(i.fields.getTextInputValue('engagement').trim());
      const likes = engagement ? nonNegative(engagement[1]!) : null, comments = engagement ? nonNegative(engagement[2]!) : null, shares = engagement ? nonNegative(engagement[3]!) : null;
      if (likes === null || comments === null || shares === null) return i.reply({ content: 'Informe as interações no formato curtidas, comentários, reposts. Exemplo: 100, 20, 5.', ephemeral: true });
      const existing = await dbResult<any[]>(supabase.from('influencer_posts').select('published_date').eq('streamer_id', streamer.id).eq('published_date', date).neq('status', 'REJECTED').limit(1));
      if (existing.length) return i.reply({ content: 'Já existe um post registrado para essa data de publicação. Cada criador pode enviar um por dia.', ephemeral: true });
      payload = { ...payload, link, likes, comments, shares, platform: i.fields.getTextInputValue('platform').trim() };
    } else {
      const link = validHttpUrl(i.fields.getTextInputValue('link'));
      const views = nonNegative(i.fields.getTextInputValue('views'));
      if (!link) return i.reply({ content: 'Informe um link http(s) válido.', ephemeral: true });
      if (views === null) return i.reply({ content: 'Views deve ser um número inteiro igual ou maior que zero.', ephemeral: true });
      payload = { ...payload, link, views, platform: i.fields.getTextInputValue('platform').trim() };
    }
    const uploaded = i.fields.getUploadedFiles('proof', true).first();
    return submitCreatorRecord(client, i, guildId, type, streamer, payload, uploaded);
  }
  if (i.customId.startsWith('earning:live:finish:')) {
    const draftId = i.customId.split(':').at(-1)!;
    const streamer = await creatorProfile(guildId, i.user.id);
    const draft = streamer && await dbResult<any>(supabase.from('creator_submission_drafts').select('*').eq('id', draftId).eq('streamer_id', streamer.id).eq('submission_type', 'LIVE').gt('expires_at', new Date().toISOString()).maybeSingle());
    if (!draft || !streamer) return i.reply({ content: 'Este formulário expirou. Inicie um novo registro pelo painel.', ephemeral: true });
    const link = validHttpUrl(i.fields.getTextInputValue('link'));
    const views = nonNegative(i.fields.getTextInputValue('views'));
    if (!link || views === null) return i.reply({ content: 'Informe um link válido e a quantidade de visualizações.', ephemeral: true });
    const uploaded = i.fields.getUploadedFiles('proof', true).first();
    const payload = { ...(draft.payload as Record<string, unknown>), link, totalViews: views };
    await submitCreatorRecord(client, i, guildId, 'LIVE', streamer, payload, uploaded);
    await dbResult(supabase.from('creator_submission_drafts').delete().eq('id', draftId));
    return;
  }
  if (i.customId.startsWith('earning:proof:')) {
    const [, , type, draftId] = i.customId.split(':');
    const streamer = await creatorProfile(guildId, i.user.id);
    const draft = streamer && await dbResult<any>(supabase.from('creator_submission_drafts').select('*').eq('id', draftId).eq('streamer_id', streamer.id).eq('submission_type', type).gt('expires_at', new Date().toISOString()).maybeSingle());
    if (!draft || !streamer) return i.reply({ content: 'Este formulário expirou. Inicie um novo registro pelo painel.', ephemeral: true });
    const uploaded = i.fields.getUploadedFiles('proof', true).first();
    if (!uploaded || !(uploaded.contentType?.startsWith('image/') || /\.(png|jpe?g|gif|webp|bmp|avif)$/i.test(uploaded.name))) return i.reply({ content: 'Anexe uma captura de tela como imagem.', ephemeral: true });
    await i.deferReply({ ephemeral: true });
    const response = await fetch(uploaded.url);
    if (!response.ok) throw new Error('Não consegui acessar o comprovante. Reabra o formulário e tente novamente.');
    const file = Buffer.from(await response.arrayBuffer());
    if (file.length > 10 * 1024 * 1024) throw new Error('O print precisa ter no máximo 10 MB.');
    const safeName = (uploaded.name || 'comprovante.png').replace(/[^a-zA-Z0-9._-]/g, '_');
    const payload = draft.payload as Record<string, any>;
    const platform = type === 'VIEWS' ? payload.platform : i.fields.getTextInputValue('platform').trim();
    const recordPayload: Record<string, unknown> = { streamerId: streamer.id, platform, proofUrl: uploaded.url, submittedById: i.user.id };
    let table: string, title: string, details: string;
    if (type === 'LIVE') {
      table = 'metric_submissions'; title = 'LIVE • AGUARDANDO APROVAÇÃO';
      Object.assign(recordPayload, { displayName: streamer.displayName, cityId: streamer.cityId, liveDate: payload.date, startTime: payload.startTime, endTime: payload.endTime, durationMinutes: payload.durationMinutes, averageViewers: payload.averageViewers, liveLink: payload.link });
      details = `**Data:** ${payload.date}\n**Início:** ${payload.startTime} • **Finalização:** ${payload.endTime ?? '—'}\n**Horas de live:** ${Math.floor(payload.durationMinutes / 60)}h ${payload.durationMinutes % 60}min\n**Média de espectadores:** ${payload.averageViewers}\n**Plataforma:** ${platform}\n[ Abrir live ](${payload.link})`;
    } else if (type === 'INFLUENCER') {
      table = 'influencer_posts'; title = 'POST INFLUENCER • AGUARDANDO APROVAÇÃO';
      Object.assign(recordPayload, { publishedDate: payload.date, postLink: payload.link, likes: payload.likes, comments: payload.comments, shares: payload.shares });
      details = `**Data publicada:** ${payload.date}\n**Curtidas:** ${payload.likes} • **Comentários:** ${payload.comments} • **Reposts:** ${payload.shares}\n**Plataforma:** ${platform}\n[ Abrir post ](${payload.link})`;
    } else {
      table = 'view_submissions'; title = 'VIEWS • AGUARDANDO APROVAÇÃO';
      Object.assign(recordPayload, { contentDate: payload.date, contentLink: payload.link, views: payload.views });
      details = `**Data:** ${payload.date}\n**Visualizações:** ${Number(payload.views).toLocaleString('pt-BR')}\n**Plataforma:** ${platform}\n[ Abrir conteúdo ](${payload.link})`;
    }
    let record: any;
    try { record = await dbResult<any>(supabase.from(table).insert(dbPayload(recordPayload)).select('*').single()); }
    catch (error) {
      if (type === 'INFLUENCER' && String(error).includes('23505')) { await dbResult(supabase.from('creator_submission_drafts').delete().eq('id', draftId)); return i.editReply('Já existe um post enviado nessa data de publicação. Cada criador pode registrar apenas um por dia.'); }
      throw error;
    }
    try {
      const channel = await reviewChannel(guildId, reviewSettings[type as keyof typeof reviewSettings].review);
      const review = await channel.send({ embeds: [embed(`📨 ${title}`, `**Criador:** <@${i.user.id}>\n**Perfil:** ${streamer.displayName ?? i.user.username} • ID ${streamer.cityId ?? '—'}\n${details}\n\n**Comprovante anexado para conferência da equipe.**`).setImage(`attachment://${safeName}`)], files: [new AttachmentBuilder(file, { name: safeName })], components: [new ActionRowBuilder<any>().addComponents(button(`creator:approve:${type}:${record.id}`, 'Aprovar', ButtonStyle.Success, '✅'), button(`creator:reject:${type}:${record.id}`, 'Recusar', ButtonStyle.Danger, '✖️'))], allowedMentions: { users: [] } });
      await dbResult(supabase.from(table).update(dbPayload({ reviewMessageId: review.id, proofUrl: review.attachments.first()?.url ?? uploaded.url })).eq('id', record.id));
    } catch (error) {
      await dbResult(supabase.from(table).delete().eq('id', record.id)).catch(() => undefined);
      throw error;
    }
    await dbResult(supabase.from('creator_submission_drafts').delete().eq('id', draftId));
    await audit(guildId, `${String(type).toLowerCase()}.submitted`, i.user.id, record.id, { platform, date: payload.date });
    return i.editReply(`✅ Comprovante encaminhado à fila de aprovação de ${type === 'LIVE' ? 'lives' : type === 'INFLUENCER' ? 'Influencer' : 'views'}.`);
  }
  if (i.customId === 'absence:submit') {
    const [d, m, y] = i.fields.getTextInputValue('return').split('/').map(Number); const expectedReturn = new Date(y!, m! - 1, d!); if (expectedReturn < new Date() || expectedReturn.getDate() !== d) return i.reply({ content: 'Informe uma data futura no formato DD/MM/AAAA.', ephemeral: true });
    const streamer = await getOrCreateStreamer(guildId, i.user.id, i.user.username); if (await dbResult<any>(supabase.from('absences').select('id').eq('streamer_id', streamer.id).eq('status', 'ACTIVE').limit(1).maybeSingle())) return i.reply({ content: 'Você já tem uma ausência ativa.', ephemeral: true });
    const reason = i.fields.getTextInputValue('reason');
    const record = await dbResult<any>(supabase.from('absences').insert(dbPayload({ streamerId: streamer.id, reason, expectedReturn })).select('*').single());
    const settings = await config(guildId); const configuredRole = process.env.ROLE_ABSENT_ID?.trim() || (typeof settings.absentRoleId === 'string' ? settings.absentRoleId : '');
    const role = !configuredRole || configuredRole === PREVIOUS_ABSENCE_ROLE_ID ? DEFAULT_ABSENCE_ROLE_ID : configuredRole;
    const member = await i.guild.members.fetch(i.user.id); await member.roles.add(role, 'Ausência registrada pelo painel de streamers').catch(error => console.error('Não foi possível aplicar o cargo de ausência:', error));
    const startedAt = record.createdAt ? new Date(record.createdAt) : new Date();
    const card = embed('🌙 AUSÊNCIA REGISTRADA', `**Criador:** ${member} (${member.user.tag})\n**Motivo:** ${reason}\n**Início:** <t:${Math.floor(startedAt.getTime() / 1000)}:F>\n**Retorno previsto:** <t:${Math.floor(expectedReturn.getTime() / 1000)}:F>\n**Cargo de ausência:** <@&${role}>\n\nO bot removerá o cargo quando chegar a data de retorno.`);
    const logChannelId = typeof settings.absenceLogChannelId === 'string' ? settings.absenceLogChannelId : process.env.CHANNEL_ABSENCE_LOG_ID?.trim() || DEFAULT_ABSENCE_LOG_CHANNEL_ID;
    const logChannel = await client.channels.fetch(logChannelId).catch(() => null); let announced = false;
    if (logChannel?.isTextBased() && !logChannel.isDMBased()) {
      try { await logChannel.send({ embeds: [card], allowedMentions: { users: [i.user.id], roles: [role] } }); announced = true; }
      catch (error) { console.error('Não foi possível publicar a ausência no canal configurado:', error); }
    }
    await i.reply({ content: `Ausência registrada até <t:${Math.floor(expectedReturn.getTime() / 1000)}:D>. ${announced ? 'A equipe foi avisada no canal de ausências.' : `Não consegui publicar no canal <#${logChannelId}>; peça à staff para conferir as permissões do bot.`}`, ephemeral: true });
    return audit(guildId, 'absence.started', i.user.id, record.id, { reason, startedAt: startedAt.toISOString(), expectedReturn: expectedReturn.toISOString(), roleId: role, logChannelId, announced });
  }
  if (i.customId.startsWith('request:submit:')) {
    const type = i.customId.split(':').at(-1) as 'CAM' | 'DV' | 'BONUS'; const streamer = await getOrCreateStreamer(guildId, i.user.id, i.user.username);
    let voucherProgress = ''; let voucherEligible = 0; let voucherCycle = '';
    if (type === 'BONUS') {
      const minimum = voucherMinimumMinutes(streamer.level);
      if (!minimum) return i.reply({ content: 'Seu perfil ainda não tem um Level aprovado. Peça à staff para conferir sua aprovação antes de solicitar voucher.', ephemeral: true });
      const cycle = bounds('month'); const eligible = await voucherEligibleMinutes(streamer.id, cycle.from, cycle.until); voucherEligible = eligible; voucherCycle = DateTime.now().setZone(env.TIMEZONE).toFormat('yyyy-LL');
      if (eligible < minimum) return i.reply({ content: `Ainda não dá para solicitar o voucher deste ciclo. Seu nível exige **${durationLabel(minimum)} elegíveis no mês** e você tem **${durationLabel(eligible)}**. Só contam os dias com ao menos 2h aprovadas (máximo 2h por dia). Suas horas completas continuam no ranking do site.`, ephemeral: true });
      const existing = await dbResult<any>(supabase.from('staff_requests').select('id').eq('streamer_id', streamer.id).eq('type', 'BONUS').eq('status', 'APPROVED').gte('reviewed_at', cycle.from.toISOString()).lt('reviewed_at', cycle.until.toISOString()).limit(1).maybeSingle());
      if (existing) return i.reply({ content: 'Seu voucher deste ciclo já foi aprovado. Você poderá solicitar novamente no próximo mês.', ephemeral: true });
      voucherProgress = `\n**Nível:** ${streamer.level.replace('_', ' ')}\n**Crédito elegível neste ciclo:** ${durationLabel(eligible)} / ${durationLabel(minimum)}\n**Critério diário:** mínimo 2h no dia; máximo 2h creditadas.`;
    }
    const reason = i.fields.getTextInputValue('reason');
    const request = await dbResult<any>(supabase.from('staff_requests').insert(dbPayload({ streamerId: streamer.id, type, details: { reason, ...(type === 'BONUS' ? { voucherCycle, voucherEligibleMinutes: voucherEligible } : {}) } })).select('*').single());
    const channel = await reviewChannel(guildId, 'requestReviewChannelId'); const message = await channel.send({ embeds: [embed(`📨 SOLICITAÇÃO DE ${type === 'BONUS' ? 'VOUCHER' : type}`, `**Solicitante:** <@${i.user.id}>\n**Perfil:** ${streamer.displayName ?? i.user.username}${voucherProgress}\n\n**Mensagem:** ${reason}`)], components: [new ActionRowBuilder<any>().addComponents(button(`request:approve:${request.id}`, 'Aprovar', ButtonStyle.Success, '✅'), button(`request:reject:${request.id}`, 'Negar', ButtonStyle.Danger, '✖️'))], allowedMentions: { users: [] } }); await dbResult(supabase.from('staff_requests').update({ review_message_id: message.id }).eq('id', request.id)); return i.reply({ content: type === 'BONUS' ? 'Pedido de voucher enviado para a staff. O cargo será liberado somente após a aprovação.' : 'Solicitação encaminhada para avaliação.', ephemeral: true });
  }
  if (i.customId.startsWith('form:reject:')) {
    if (!await isReviewer(i)) return i.reply({ content: 'Apenas a equipe pode avaliar.', ephemeral: true }); const userId = i.customId.split(':').at(-1)!, reason = i.fields.getTextInputValue('reason');
    const pending = await dbResult<any>(supabase.from('applications').select('*').eq('guild_id', guildId).eq('applicant_id', userId).eq('status', 'PENDING').order('submitted_at', { ascending: false }).limit(1).maybeSingle()); if (!pending) return i.reply({ content: 'Formulário já analisado.', ephemeral: true }); const done = await decideApplication(guildId, userId, i.user.id, false, reason); await sendFormDecisionDM(client, userId, false, `Desta vez não foi possível aprovar sua inscrição. **Motivo informado pela equipe:** ${reason}\n\nNão desanime: revise os pontos acima, fortaleça seu perfil/conteúdo e tente novamente quando estiver pronto. A equipe terá prazer em analisar uma nova inscrição.`); await i.reply({ content: 'Candidato recebeu no privado uma mensagem de incentivo com o motivo da decisão.', ephemeral: true }); if (pending.reviewMessageId && i.channel?.isTextBased() && !i.channel.isDMBased()) { const message = await i.channel.messages.fetch(pending.reviewMessageId).catch(() => null); await message?.delete().catch(error => console.error('Não consegui remover o formulário reprovado da fila:', error)); } return audit(guildId, 'application.rejected', i.user.id, done.id, { reason });
  }
  if (i.customId.startsWith('creator:reject:')) {
    if (!await isReviewer(i)) return i.reply({ content: 'Apenas a equipe pode avaliar.', ephemeral: true });
    const [, , type, id] = i.customId.split(':');
    const reason = i.fields.getTextInputValue('reason');
    await handleCreatorDecision(client, i as any, type as 'LIVE' | 'INFLUENCER' | 'VIEWS', id!, false, reason);
    return;
  }
  if (i.customId.startsWith('metric:reject:')) {
    if (!await isReviewer(i)) return i.reply({ content: 'Apenas a equipe pode avaliar.', ephemeral: true }); const id = i.customId.split(':').at(-1)!, reason = i.fields.getTextInputValue('reason'); const pending = await dbResult<any>(supabase.from('metric_submissions').select('*').eq('id', id).eq('status', 'PENDING').maybeSingle()); if (!pending) return i.reply({ content: 'Métrica já analisada.', ephemeral: true }); const done = await decideMetric(id, i.user.id, false, reason); await sendDM(client, done.streamer.discordId, '❌ MÉTRICA RECUSADA', `Motivo: ${reason}`); await i.reply({ content: 'Streamer notificado por DM.', ephemeral: true }); if (pending.reviewMessageId && i.channel?.isTextBased() && !i.channel.isDMBased()) { const msg = await i.channel.messages.fetch(pending.reviewMessageId).catch(() => null); await msg?.edit({ embeds: [embed('❌ MÉTRICA RECUSADA', `<@${done.streamer.discordId}>\nMotivo: ${reason}`)], components: [] }); } return;
  }
  if (i.customId.startsWith('request:reject:')) {
    if (!await isReviewer(i)) return i.reply({ content: 'Apenas a equipe pode avaliar.', ephemeral: true }); const id = i.customId.split(':').at(-1)!; const request = await dbResult<any>(supabase.from('staff_requests').select('*,streamer:streamers(*)').eq('id', id).eq('status', 'PENDING').maybeSingle()); if (!request) return i.reply({ content: 'Solicitação já analisada.', ephemeral: true }); const reason = i.fields.getTextInputValue('reason'); const done = await dbResult<any>(supabase.from('staff_requests').update(dbPayload({ status: 'REJECTED', reviewerId: i.user.id, reviewReason: reason, reviewedAt: new Date() })).eq('id', id).select('*').single()); await sendDM(client, request.streamer.discordId, '❌ SOLICITAÇÃO NEGADA', `Motivo: ${reason}`); await i.reply({ content: 'Solicitante notificado por DM.', ephemeral: true }); if (request.reviewMessageId && i.channel?.isTextBased() && !i.channel.isDMBased()) { const msg = await i.channel.messages.fetch(request.reviewMessageId).catch(() => null); await msg?.edit({ embeds: [embed('❌ SOLICITAÇÃO NEGADA', `<@${request.streamer.discordId}>\nMotivo: ${reason}`)], components: [] }); } return audit(guildId, 'request.rejected', i.user.id, done.id);
  }
  if (i.customId === 'ticket:add-member') { if (!await isReviewer(i)) return i.reply({ content: 'Apenas equipe pode adicionar membros.', ephemeral: true }); const member = await i.guild.members.fetch(i.fields.getTextInputValue('id').replace(/\D/g, '')).catch(() => null); if (!member || !i.channel || i.channel.type !== ChannelType.GuildText) return i.reply({ content: 'Membro ou ticket inválido.', ephemeral: true }); const ticket = await dbResult<any>(supabase.from('tickets').select('*').eq('channel_id', i.channel.id).maybeSingle()); if (!ticket || ticket.status !== 'OPEN') return i.reply({ content: 'Este canal não corresponde a um ticket aberto.', ephemeral: true }); await i.channel.permissionOverwrites.edit(member.id, { ViewChannel: true, SendMessages: true, ReadMessageHistory: true, AttachFiles: true }); await audit(i.guild.id, 'ticket.member_added', i.user.id, ticket.id, { channelId: i.channel.id, addedMemberId: member.id, openerId: ticket.openerId }); return i.reply({ content: `${member} adicionado ao ticket.`, ephemeral: true }); }
}

async function handleConfig(client: Client, i: ChatInputCommandInteraction) {
  if (!i.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) return i.reply({ content: 'Somente administradores podem configurar os painéis.', ephemeral: true }); if (!i.guildId || !i.guild) return i.reply({ content: 'Use no servidor.', ephemeral: true }); const guildId = i.guildId, sub = i.options.getSubcommand(), group = i.options.getSubcommandGroup(false);
  if (group === 'publicar') { const kind = (sub === 'metricas' ? 'METRICS' : sub.toUpperCase().replaceAll('-', '_')) as typeof publicPanelKinds[number]; if (!(publicPanelKinds as readonly string[]).includes(kind)) return i.reply({ content: 'Painel inválido.', ephemeral: true }); const channel = i.options.getChannel('canal', true); await publishPanel(client, guildId, kind, channel.id); return i.reply({ content: `**${panelTitles[kind]}** publicado/atualizado em ${channel}.`, ephemeral: true }); }
  if (sub === 'definir-painel') { const kind = i.options.getString('painel', true) as typeof publicPanelKinds[number], channel = i.options.getChannel('canal', true), saved = await config(guildId); await setConfig(guildId, 'panelChannels', { ...((saved.panelChannels ?? {}) as object), [kind]: channel.id }); await publishPanel(client, guildId, kind, channel.id); return i.reply({ content: `**${panelTitles[kind]}** publicado e vinculado em ${channel}.`, ephemeral: true }); }
  if (sub === 'editar-texto') { const kind = i.options.getString('painel', true) as typeof publicPanelKinds[number], title = i.options.getString('titulo', true), body = i.options.getString('texto', true); await setPanelText(guildId, kind, title, body); const row = await dbResult<any>(supabase.from('panel_contents').select('*').eq('guild_id', guildId).eq('kind', kind).maybeSingle()); if (row?.channelId) await publishPanel(client, guildId, kind, row.channelId); return i.reply({ content: `Texto de **${title}** salvo.`, ephemeral: true }); }
  if (sub === 'meta') { await setGoals(guildId, i.options.getNumber('semanal', true), i.options.getNumber('mensal', true), i.options.getNumber('premio', true)); return i.reply({ content: 'Metas salvas.', ephemeral: true }); }
  if (sub === 'cargo') { const key = i.options.getString('chave', true), id = i.options.getString('id', true), role = await i.guild.roles.fetch(id).catch(() => null); if (!role) return i.reply({ content: 'Cargo não encontrado.', ephemeral: true }); await setConfig(guildId, key, role.id); return i.reply({ content: `Cargo **${role.name}** salvo.`, ephemeral: true }); }
  if (sub === 'canal') { const key = i.options.getString('chave', true), channel = i.options.getChannel('destino', true); await setConfig(guildId, key, channel.id); return i.reply({ content: `Destino **${key}** salvo como ${channel}.`, ephemeral: true }); }
  if (sub === 'publicar-todos') { await i.deferReply({ ephemeral: true }); const saved = await config(guildId), map = (saved.panelChannels ?? {}) as Record<string, string>; let count = 0; const missing: string[] = []; for (const kind of publicPanelKinds) { const id = map[kind]; if (!id) { missing.push(panelTitles[kind]); continue; } await publishPanel(client, guildId, kind, id); count++; } return i.editReply(`Atualizados **${count}** painéis.${missing.length ? ` Sem canal: ${missing.join(', ')}.` : ''}`); }
  return i.reply({ content: 'Ação desconhecida.', ephemeral: true });
}

export function registerInteractions(client: Client) {
  client.on(Events.InteractionCreate, async interaction => {
    try { if (interaction.isButton()) await handleButton(client, interaction); else if (interaction.isModalSubmit()) await handleModal(client, interaction); else if (interaction.isChatInputCommand() && interaction.commandName === 'config') await handleConfig(client, interaction); }
    catch (error) { console.error('Interaction error:', error); if (interaction.isRepliable()) { const text = error instanceof Error ? error.message : 'Erro inesperado.'; if (interaction.replied || interaction.deferred) await interaction.followUp({ content: text, ephemeral: true }).catch(() => undefined); else await interaction.reply({ content: text, ephemeral: true }).catch(() => undefined); } }
  });
  client.on(Events.MessageCreate, async message => {
    if (message.author.bot) return;
    try {
      const run = forms.get(message.author.id);
      if (run && message.channel.isDMBased()) {
        if (Date.now() - run.last > 600_000) { forms.delete(message.author.id); await dbResult(supabase.from('applications').delete().eq('id', run.id)); return message.reply('Formulário expirado. Abra o painel para iniciar novamente.'); }
        if (message.content.trim().toLowerCase() === 'cancelar') { forms.delete(message.author.id); await dbResult(supabase.from('applications').delete().eq('id', run.id)); return message.reply('Formulário cancelado.'); }
        if (run.step === questions.length - 1) { const file = message.attachments.find(a => a.contentType?.startsWith('image/')); if (!file) return message.reply('Anexe uma imagem de perfil.'); run.answers.push(file.url); }
        else { const answer = message.content.trim(); if (!answer) return message.reply('Escreva sua resposta.'); if (run.step === 2 && !validHttpUrl(answer)) return message.reply('Envie um link http(s) válido.'); run.answers.push(answer); }
        run.step++; if (run.step < questions.length) return askQuestion(client, message.author.id); await submitForm(client, env.DISCORD_GUILD_ID, message.author.id, run); return message.reply('✅ Formulário encaminhado para análise.');
      }
    } catch (error) { console.error('MessageCreate error:', error); }
  });
}
