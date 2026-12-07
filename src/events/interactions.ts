import { ActionRowBuilder, ButtonInteraction, ChatInputCommandInteraction, ChannelType, Client, EmbedBuilder, Events, ModalBuilder, ModalSubmitInteraction, PermissionFlagsBits, TextInputBuilder, TextInputStyle, ButtonStyle } from 'discord.js';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { prisma } from '../db';
import { env } from '../config';
import { button, embed, validHttpUrl } from '../lib/ui';
import { finishLive, getOrCreateStreamer, leaderboard, openLive } from '../services/streamers';
import { applyConfiguredStreamerRole, decideApplication, decideMetric, type StreamerLevel } from '../services/review';
import { setConfig, setGoals, setPanelText } from '../services/panels';
import { panelTitles } from '../panels/content';
import { publicPanelKinds, publishPanel } from '../panels/publish';

const questions = ['Nome do Canal / Perfil', 'Plataforma principal (TikTok, YouTube, Twitch, Kick ou outra)', 'Link direto do canal', 'Idade real', 'Quantidade de seguidores/inscritos', 'ID na cidade (ou se ainda vai criar)', 'Há quanto tempo joga GTA RP e qual o foco do conteúdo?', '[RP — Metagaming] O que faria se o chat passasse informação privilegiada durante uma ação?', '[RP — Amor à Vida] Como reagiria sob a mira de uma arma em abordagem ou sequestro?', 'Por que quer representar a cidade e quantas vezes por semana costuma fazer live?', 'Foto do perfil (envie uma imagem como anexo)'];
const forms = new Map<string, { id: string; answers: string[]; step: number; last: number }>();
const demoApplications = new Map<string, { guildId: string; answers: string[]; reviewMessageId: string }>();
const metricUploads = new Map<string, { name: string; cityId: string; minutes: number; channel: string; expires: number }>();
const botOnlyMode = process.env.BOT_ONLY_MODE?.trim().toLowerCase() === 'true';
type Field = [string, string, TextInputStyle, boolean];
const short = (id: string, label: string, required = true): Field => [id, label, TextInputStyle.Short, required];
const para = (id: string, label: string, required = true): Field => [id, label, TextInputStyle.Paragraph, required];
function makeModal(id: string, title: string, fields: Field[]) { return new ModalBuilder().setCustomId(id).setTitle(title).addComponents(...fields.map(([key, label, style, required]) => new ActionRowBuilder<TextInputBuilder>().addComponents(new TextInputBuilder().setCustomId(key).setLabel(label).setStyle(style).setRequired(required)))); }
async function config(guildId: string) { return (await prisma.guildConfig.findUnique({ where: { guildId } }))?.values as Record<string, unknown> | undefined ?? {}; }
async function isReviewer(i: ButtonInteraction | ModalSubmitInteraction) {
  if (!i.inGuild() || typeof i.member === 'string' || !i.member || !('roles' in i.member)) return false;
  if (i.memberPermissions?.has(PermissionFlagsBits.Administrator) || i.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) return true;
  const roleId = botOnlyMode ? process.env.ROLE_REVIEWER_ID : (await config(i.guildId)).reviewerRoleId;
  return typeof roleId === 'string' && 'cache' in i.member.roles && i.member.roles.cache.has(roleId);
}
async function audit(guildId: string, action: string, actorId?: string, subjectId?: string, details?: object) { if (!botOnlyMode) await prisma.auditLog.create({ data: { guildId, action, actorId, subjectId, details } }); }
async function reviewChannel(guildId: string, setting: string) {
  const demoMap: Record<string, string> = { formReviewChannelId: 'CHANNEL_FORM_REVIEW_ID' };
  const id = botOnlyMode ? process.env[demoMap[setting] ?? ''] : (await config(guildId))[setting];
  if (typeof id !== 'string') throw new Error(`Configure ${setting} com /config canal antes de usar este painel.`);
  const { client } = await import('../bot/client'); const channel = await client.channels.fetch(id);
  if (!channel?.isTextBased() || channel.isDMBased()) throw new Error('Canal de revisão inválido.');
  return channel;
}
async function sendDM(client: Client, userId: string, title: string, body: string) { const user = await client.users.fetch(userId); await user.send({ embeds: [embed(title, body)] }); }
function questionBanner() { const p = process.env.ASSET_FORM_BANNER_PATH; return p && !p.includes('[INSERIR') && existsSync(resolve(p)) ? [{ attachment: resolve(p), name: 'formulario.gif' }] : []; }
async function askQuestion(client: Client, userId: string) { const run = forms.get(userId); if (!run) return; run.last = Date.now(); await (await client.users.fetch(userId)).send({ embeds: [embed(`FORMULÁRIO • ${run.step + 1}/${questions.length}`, `**${questions[run.step]}**${run.step === 10 ? '\n\nAnexe a imagem como arquivo.' : ''}\n\nVocê tem 10 minutos para responder. Digite **cancelar** para encerrar.`)] }); }
async function startForm(i: ButtonInteraction) {
  if (!i.guildId) return i.reply({ content: 'Abra este painel dentro do servidor.', ephemeral: true });
  if (forms.has(i.user.id)) return i.reply({ content: 'Você já tem um formulário em andamento na DM.', ephemeral: true });
  await i.deferReply({ ephemeral: true });
  try {
    if (!botOnlyMode && await prisma.application.findFirst({ where: { guildId: i.guildId, applicantId: i.user.id, status: 'PENDING' } })) return i.editReply('Seu formulário já está aguardando análise.');
    await i.user.createDM(); const record = botOnlyMode ? null : await prisma.application.create({ data: { guildId: i.guildId, applicantId: i.user.id, answers: [] } });
    forms.set(i.user.id, { id: record?.id ?? `demo-${i.user.id}-${Date.now()}`, answers: [], step: 0, last: Date.now() });
    await i.user.send({ embeds: [embed('📝 RECRUTAMENTO • ESTÚDIO STREAMER', 'Sua próxima história na Distrito começa aqui. Responda às perguntas no privado e, ao final, envie uma imagem do seu perfil. A equipe vai analisar sua inscrição.')] , files: questionBanner() });
    await askQuestion(i.client, i.user.id); return i.editReply('Enviei o formulário por mensagem privada.');
  } catch { forms.delete(i.user.id); return i.editReply('Não consegui enviar uma DM. Ative mensagens diretas deste servidor e tente de novo.'); }
}
async function submitForm(client: Client, guildId: string, userId: string, run: { id: string; answers: string[] }) {
  const app = botOnlyMode ? null : await prisma.application.update({ where: { id: run.id }, data: { answers: run.answers, profileImageUrl: run.answers.at(-1), status: 'PENDING', submittedAt: new Date() } }); forms.delete(userId);
  const channel = await reviewChannel(guildId, 'formReviewChannelId');
  const reviewEmbed = embed('📝 NOVO FORMULÁRIO • ESTÚDIO STREAMER', `**Candidato:** <@${userId}>\n**Níveis em ordem de força:** Level 4 → Level 3 → Level 2 → Level 1\n**Categorias:** Veterano / Criador (Levels 4–3) e Iniciante (Levels 2–1)\n\n${run.answers.slice(0, -1).map((answer, n) => `**${n + 1}. ${questions[n]}**\n${answer}`).join('\n\n')}`).setImage(run.answers.at(-1) ?? null);
  const message = await channel.send({ embeds: [reviewEmbed], components: [new ActionRowBuilder<any>().addComponents(button(`form:approve:${userId}:LEVEL_4`, 'Veterano • L4', ButtonStyle.Primary, '4️⃣'), button(`form:approve:${userId}:LEVEL_3`, 'Veterano • L3', ButtonStyle.Primary, '3️⃣'), button(`form:approve:${userId}:LEVEL_2`, 'Iniciante • L2', ButtonStyle.Success, '2️⃣'), button(`form:approve:${userId}:LEVEL_1`, 'Iniciante • L1', ButtonStyle.Success, '1️⃣')), new ActionRowBuilder<any>().addComponents(button(`form:reject:${userId}`, 'Negar formulário', ButtonStyle.Danger, '✖️'))], allowedMentions: { users: [] } });
  if (botOnlyMode) demoApplications.set(userId, { guildId, answers: run.answers, reviewMessageId: message.id });
  else await prisma.application.update({ where: { id: app!.id }, data: { reviewChannelId: message.channelId, reviewMessageId: message.id } });
  await sendDM(client, userId, '✅ FORMULÁRIO ENVIADO', 'Sua inscrição foi encaminhada para avaliação. Você receberá a decisão por DM.');
  await audit(guildId, 'application.submitted', userId, app?.id);
}
function bounds(period: 'week' | 'month') { const now = new Date(); const from = period === 'week' ? new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7)) : new Date(now.getFullYear(), now.getMonth(), 1); from.setHours(0, 0, 0, 0); const until = period === 'week' ? new Date(from.getTime() + 7 * 86400000) : new Date(now.getFullYear(), now.getMonth() + 1, 1); return { from, until }; }
async function showRanking(i: ButtonInteraction) { const w = bounds('week'), m = bounds('month'); const [weekly, monthly] = await Promise.all([leaderboard(w.from, w.until), leaderboard(m.from, m.until)]); const list = (rows: typeof weekly) => rows.length ? rows.map((x, n) => `**${n + 1}.** ${x.streamer.displayName ?? ''} <@${x.streamer.discordId}> — **${(x.minutes / 60).toFixed(1)}h**`).join('\n') : '_Ainda sem métricas aprovadas._'; return i.reply({ embeds: [embed('🏆 RANKING DE STREAMERS', `**SEMANA**\n${list(weekly)}\n\n**MÊS**\n${list(monthly)}`)], ephemeral: true }); }
async function sendApprovedMetric(client: Client, guildId: string, item: Awaited<ReturnType<typeof decideMetric>>) {
  const id = (await config(guildId)).metricApprovedChannelId; if (typeof id !== 'string') return;
  const channel = await client.channels.fetch(id).catch(() => null); if (!channel?.isTextBased() || channel.isDMBased()) return;
  const w = bounds('week'), m = bounds('month'); const [week, month, goal] = await Promise.all([prisma.metricSubmission.aggregate({ where: { streamerId: item.streamerId, status: 'APPROVED', submittedAt: { gte: w.from, lt: w.until } }, _sum: { durationMinutes: true } }), prisma.metricSubmission.aggregate({ where: { streamerId: item.streamerId, status: 'APPROVED', submittedAt: { gte: m.from, lt: m.until } }, _sum: { durationMinutes: true } }), prisma.guildConfig.findUnique({ where: { guildId } })]);
  const total = week._sum.durationMinutes ?? 0, target = goal?.weeklyGoalMinutes ?? 1080;
  await channel.send({ embeds: [embed('📊 MÉTRICA APROVADA', `**Streamer:** <@${item.streamer.discordId}>\n**Nome:** ${item.displayName}\n**ID:** ${item.cityId}\n**Aprovadas agora:** ${Math.floor(item.durationMinutes / 60)}h ${item.durationMinutes % 60}min\n**Total semanal:** ${(total / 60).toFixed(1)}h / ${(target / 60).toFixed(1)}h\n**Total mensal:** ${((month._sum.durationMinutes ?? 0) / 60).toFixed(1)}h\n${total >= target ? '✅ **Meta semanal alcançada!**' : `Faltam **${((target - total) / 60).toFixed(1)}h** para a meta semanal.`}`)] });
}

async function openTicket(i: ButtonInteraction, type: 'SUPPORT' | 'QUESTIONS') {
  if (!i.guild) return i.reply({ content: 'Use o painel dentro do servidor.', ephemeral: true });
  const open = await prisma.ticket.findFirst({ where: { guildId: i.guild.id, openerId: i.user.id, status: 'OPEN' } }); if (open) return i.reply({ content: `Você já tem atendimento aberto: <#${open.channelId}>`, ephemeral: true });
  const settings = await config(i.guild.id); if (typeof settings.ticketCategoryId !== 'string') return i.reply({ content: 'A equipe ainda não configurou a categoria de tickets.', ephemeral: true });
  const permissions: any[] = [{ id: i.guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] }, { id: i.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.AttachFiles] }, { id: i.client.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.ManageChannels, PermissionFlagsBits.AttachFiles] }];
  if (typeof settings.reviewerRoleId === 'string') permissions.push({ id: settings.reviewerRoleId, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory] });
  const channel = await i.guild.channels.create({ name: `ticket-${type === 'SUPPORT' ? 'suporte' : 'duvidas'}-${i.user.username}`.toLowerCase().replace(/[^a-z0-9-]/g, '-').slice(0, 95), type: ChannelType.GuildText, parent: settings.ticketCategoryId, permissionOverwrites: permissions });
  const ticket = await prisma.ticket.create({ data: { guildId: i.guild.id, channelId: channel.id, openerId: i.user.id, type } });
  await channel.send({ content: `<@${i.user.id}>`, embeds: [embed(type === 'SUPPORT' ? '🛠️ SUPORTE' : '❔ DÚVIDAS', 'Descreva seu pedido aqui. A equipe continuará neste canal privado.')], components: [new ActionRowBuilder<any>().addComponents(button('ticket:claim', 'Assumir', ButtonStyle.Primary, '🙋'), button('ticket:add', 'Adicionar Membro', ButtonStyle.Secondary, '➕'), button('ticket:close', 'Fechar Ticket', ButtonStyle.Danger, '🔒'))], allowedMentions: { users: [i.user.id] } });
  await i.reply({ content: `Atendimento criado: ${channel}`, ephemeral: true }); await audit(i.guild.id, `ticket.opened.${ticket.type.toLowerCase()}`, i.user.id, channel.id);
}
async function handleTicket(i: ButtonInteraction) {
  if (!i.guild || !i.channel || i.channel.type !== ChannelType.GuildText) return i.reply({ content: 'Este botão é para ser usado dentro de um ticket.', ephemeral: true });
  const ticket = await prisma.ticket.findUnique({ where: { channelId: i.channel.id } }); if (!ticket || ticket.status !== 'OPEN') return i.reply({ content: 'Ticket indisponível ou fechado.', ephemeral: true });
  if (i.customId === 'ticket:claim') { if (!await isReviewer(i)) return i.reply({ content: 'Somente a equipe pode assumir o ticket.', ephemeral: true }); await prisma.ticket.update({ where: { id: ticket.id }, data: { claimedById: i.user.id } }); return i.reply({ embeds: [embed('🙋 ATENDIMENTO ASSUMIDO', `<@${i.user.id}> assumiu o atendimento.`)] }); }
  if (i.customId === 'ticket:add') { if (!await isReviewer(i)) return i.reply({ content: 'Somente a equipe pode adicionar pessoas.', ephemeral: true }); return i.showModal(makeModal('ticket:add-member', 'ADICIONAR MEMBRO', [short('id', 'ID Discord do membro')])); }
  if (i.user.id !== ticket.openerId && !await isReviewer(i)) return i.reply({ content: 'Só a pessoa que abriu o ticket ou a equipe pode fechar.', ephemeral: true });
  await i.deferReply({ ephemeral: true }); const transcript = await makeTranscript(i.channel);
  const logId = (await config(i.guild.id)).ticketLogChannelId; if (typeof logId === 'string') { const log = await i.client.channels.fetch(logId).catch(() => null); if (log?.isTextBased() && !log.isDMBased()) await log.send({ embeds: [embed('🔒 TICKET ENCERRADO', `Canal: #${i.channel.name}\nAutor: <@${ticket.openerId}>\nPor: <@${i.user.id}>`)], files: [{ attachment: transcript, name: `${i.channel.name}.html` }] }); }
  await prisma.ticket.update({ where: { id: ticket.id }, data: { status: 'CLOSED', closedAt: new Date() } }); await i.editReply('Ticket fechado e transcript enviado ao canal de registro.');
  await i.channel.send({ embeds: [embed('🔒 TICKET ENCERRADO', 'Este canal será removido em alguns segundos.')] }); setTimeout(() => i.channel?.delete('Ticket encerrado').catch(() => undefined), 7_000);
}

async function makeTranscript(channel: import('discord.js').TextChannel): Promise<Buffer> {
  const messages = await channel.messages.fetch({ limit: 100 });
  const rows = [...messages.values()].reverse().map(message => {
    const body = escapeHtml(message.content || '');
    const attachments = [...message.attachments.values()].map(file => `<li><a href="${escapeHtml(file.url)}">${escapeHtml(file.name ?? 'Anexo')}</a></li>`).join('');
    const embeds = message.embeds.map(item => `<div class="embed">${escapeHtml(item.title ?? '')}<br>${escapeHtml(item.description ?? '')}</div>`).join('');
    return `<article><header><strong>${escapeHtml(message.author.tag)}</strong> <time>${message.createdAt.toISOString()}</time></header><p>${body.replaceAll('\n', '<br>')}</p>${attachments ? `<ul>${attachments}</ul>` : ''}${embeds}</article>`;
  }).join('\n');
  return Buffer.from(`<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>Transcrição ${escapeHtml(channel.name)}</title><style>body{font:15px system-ui;background:#111;color:#eee;max-width:900px;margin:2rem auto}article{padding:1rem;border-bottom:1px solid #333}time{color:#aaa;font-size:12px}.embed{border-left:4px solid #f5b400;background:#1b1b1b;padding:1rem}a{color:#ffd34e}</style><h1>Transcrição • ${escapeHtml(channel.name)}</h1>${rows}</html>`, 'utf8');
}
function escapeHtml(value: string) { return value.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!); }

async function handleButton(client: Client, i: ButtonInteraction) {
  if (botOnlyMode && !i.customId.startsWith('form:approve:') && !i.customId.startsWith('form:reject:')) {
    if (i.customId === 'live:start') return i.showModal(makeModal('live:submit', 'ESTOU ON • DISTRITO RP', [short('name', 'Nome de streamer'), short('city', 'ID na cidade'), short('link', 'Link da live'), short('title', 'Título da live')]));
    if (i.customId === 'metric:start') return i.showModal(makeModal('metric:submit', 'REGISTRAR MÉTRICAS', [short('name', 'Nome do streamer'), short('city', 'ID na cidade'), short('minutes', 'Duração total em minutos')]));
    if (i.customId === 'absence:start') return i.showModal(makeModal('absence:submit', 'REGISTRAR AUSÊNCIA', [para('reason', 'Motivo da ausência'), short('return', 'Retorno previsto DD/MM/AAAA')]));
    if (['request:CAM', 'request:DV', 'request:BONUS'].includes(i.customId)) { const type = i.customId.slice('request:'.length); return i.showModal(makeModal(`request:submit:${type}`, `SOLICITAR ${type}`, [type === 'BONUS' ? para('reason', 'Descreva a bonificação') : short('reason', `Motivo do pedido ${type}`)])); }
    if (i.customId === 'form:start') return startForm(i);
    if (i.customId === 'live:stop') return i.reply({ content: '⏹️ O encerramento de lives será habilitado quando o banco estiver configurado.', ephemeral: true });
    if (i.customId === 'ranking:show') return i.reply({ content: '🏆 O ranking será exibido quando houver métricas no banco.', ephemeral: true });
    if (i.customId.startsWith('form:') || i.customId.startsWith('metric:') || i.customId.startsWith('request:')) return i.reply({ content: 'A análise destas solicitações será habilitada quando o banco estiver configurado.', ephemeral: true });
    if (i.customId.startsWith('ticket:')) return i.reply({ content: '🎫 Os tickets serão habilitados quando o banco estiver configurado.', ephemeral: true });
    return i.reply({ content: 'Este botão ficará disponível quando o banco estiver configurado.', ephemeral: true });
  }
  if (i.customId === 'form:start') return startForm(i);
  if (i.customId === 'live:start') return i.showModal(makeModal('live:submit', 'ESTOU ON • DISTRITO RP', [short('name', 'Nome de streamer'), short('city', 'ID na cidade'), short('link', 'Link da live'), short('title', 'Título da live')]));
  if (i.customId === 'live:stop') { if (!i.guildId) return i.reply({ content: 'Use dentro do servidor.', ephemeral: true }); const live = await finishLive(i.guildId, i.user.id); await i.reply({ content: `Live encerrada. Duração para conferência: **${Math.floor(live.durationMinutes! / 60)}h ${live.durationMinutes! % 60}min**. Registre as métricas pelo painel.`, ephemeral: true }); return audit(i.guildId, 'live.ended', i.user.id, live.id); }
  if (i.customId === 'metric:start') return i.showModal(makeModal('metric:submit', 'REGISTRAR MÉTRICAS', [short('name', 'Nome do streamer'), short('city', 'ID na cidade'), short('minutes', 'Duração total em minutos')]));
  if (i.customId === 'absence:start') return i.showModal(makeModal('absence:submit', 'REGISTRAR AUSÊNCIA', [para('reason', 'Motivo da ausência'), short('return', 'Retorno previsto DD/MM/AAAA')]));
  if (['request:CAM', 'request:DV', 'request:BONUS'].includes(i.customId)) { const type = i.customId.slice('request:'.length); return i.showModal(makeModal(`request:submit:${type}`, `SOLICITAR ${type}`, [type === 'BONUS' ? para('reason', 'Descreva a bonificação') : short('reason', `Motivo do pedido ${type}`)])); }
  if (i.customId === 'ticket:SUPPORT' || i.customId === 'ticket:QUESTIONS') return openTicket(i, i.customId.endsWith('SUPPORT') ? 'SUPPORT' : 'QUESTIONS');
  if (i.customId.startsWith('ticket:')) return handleTicket(i);
  if (i.customId === 'ranking:show') return showRanking(i);
  if (i.customId.startsWith('form:approve:') || i.customId.startsWith('form:reject:')) {
    if (!await isReviewer(i)) return i.reply({ content: 'Apenas a equipe avaliadora pode decidir.', ephemeral: true });
    const [, action, userId, selectedLevel] = i.customId.split(':'); if (action === 'reject') return i.showModal(makeModal(`form:reject:${userId}`, 'NEGAR FORMULÁRIO', [para('reason', 'Motivo enviado ao candidato')]));
    const level = selectedLevel as StreamerLevel;
    if (!['LEVEL_1', 'LEVEL_2', 'LEVEL_3', 'LEVEL_4'].includes(level)) return i.reply({ content: 'Selecione o botão do nível que a equipe aprovou.', ephemeral: true });
    if (botOnlyMode) {
      const pendingDemo = demoApplications.get(userId!);
      if (!pendingDemo || pendingDemo.guildId !== i.guildId || pendingDemo.reviewMessageId !== i.message.id) return i.reply({ content: 'Este formulário demonstrativo já foi analisado ou expirou.', ephemeral: true });
      const answers = pendingDemo.answers; const displayName = typeof answers[0] === 'string' ? answers[0] : 'Streamer';
      const levelNumber = level.slice(-1); const roleId = process.env[`ROLE_STREAMER_LEVEL_${levelNumber}_ID`];
      if (!roleId || roleId.includes('[INSERIR')) return i.reply({ content: `Configure ROLE_STREAMER_LEVEL_${levelNumber}_ID para aprovar neste nível.`, ephemeral: true });
      await i.deferUpdate();
      const guild = await i.client.guilds.fetch(i.guildId!); const member = await guild.members.fetch(userId!);
      const otherRoles = [1, 2, 3, 4].map(number => process.env[`ROLE_STREAMER_LEVEL_${number}_ID`]).filter((id): id is string => Boolean(id) && id !== roleId && member.roles.cache.has(id!));
      if (otherRoles.length) await member.roles.remove(otherRoles, 'Alteração do nível no formulário demonstrativo');
      await member.roles.add(roleId, 'Formulário demonstrativo aprovado');
      const nickname = `STREAMER ${levelNumber} | ${displayName}`.slice(0, 32); await member.setNickname(nickname, 'Formulário demonstrativo aprovado');
      const category = ['LEVEL_1', 'LEVEL_2'].includes(level) ? 'Streamer Iniciante' : 'Criador de Conteúdo Veterano';
      await sendDM(client, userId!, '✅ FORMULÁRIO APROVADO', `Você foi aprovado como **${category} • ${level.replace('_', ' ')}**. Apelido: **${nickname}**.`);
      demoApplications.delete(userId!);
      await i.message.edit({ embeds: [embed('✅ FORMULÁRIO APROVADO', `Candidato: <@${userId}>\nCategoria: **${category}**\nCargo aplicado: <@&${roleId}>\nApelido atualizado: **${nickname}**\nAprovado por: <@${i.user.id}>`)], components: [] });
      return;
    }
    const pending = await prisma.application.findFirst({ where: { guildId: i.guildId!, applicantId: userId!, status: 'PENDING' }, orderBy: { submittedAt: 'desc' } }); if (!pending || pending.reviewMessageId !== i.message.id) return i.reply({ content: 'Este formulário já foi analisado.', ephemeral: true });
    const answers = Array.isArray(pending.answers) ? pending.answers : []; const displayName = typeof answers[0] === 'string' ? answers[0] : 'Streamer';
    const member = await i.client.guilds.fetch(i.guildId!).then(g => g.members.fetch(userId!)); await applyConfiguredStreamerRole(member, level, displayName);
    const application = await decideApplication(i.guildId!, userId!, i.user.id, true, undefined, level);
    const category = ['LEVEL_1', 'LEVEL_2'].includes(level) ? 'Streamer Iniciante' : 'Criador de Conteúdo Veterano';
    await sendDM(client, userId!, '✅ FORMULÁRIO APROVADO', `Parabéns! Você foi aprovado como **${category} • ${level.replace('_', ' ')}**. Seu apelido foi atualizado para **STREAMER ${level.slice(-1)} | ${displayName}**.`);
    await i.update({ embeds: [embed('✅ FORMULÁRIO APROVADO', `Candidato: <@${userId}>\nCategoria: **${category}**\nCargo: **${level.replace('_', ' ')}**\nApelido atualizado para **STREAMER ${level.slice(-1)} | ${displayName}**\nResponsável: <@${i.user.id}>`)], components: [] }); return audit(i.guildId!, 'application.approved', i.user.id, application.id, { level, category });
  }
  if (i.customId.startsWith('metric:approve:') || i.customId.startsWith('metric:reject:')) {
    if (!await isReviewer(i)) return i.reply({ content: 'Apenas a equipe avaliadora pode decidir.', ephemeral: true }); const [, action, id] = i.customId.split(':');
    if (action === 'reject') return i.showModal(makeModal(`metric:reject:${id}`, 'RECUSAR MÉTRICA', [para('reason', 'Motivo enviado ao streamer')]));
    const pending = await prisma.metricSubmission.findFirst({ where: { id, status: 'PENDING' } }); if (!pending || pending.reviewMessageId !== i.message.id) return i.reply({ content: 'Esta métrica já foi analisada.', ephemeral: true });
    const item = await decideMetric(id!, i.user.id, true); await sendDM(client, item.streamer.discordId, '✅ MÉTRICA APROVADA', `${item.durationMinutes} minutos foram aprovados.`); await sendApprovedMetric(client, i.guildId!, item); await i.update({ embeds: [embed('✅ MÉTRICA APROVADA', `<@${item.streamer.discordId}> • ${item.durationMinutes} minutos por <@${i.user.id}>`)], components: [] }); return audit(i.guildId!, 'metric.approved', i.user.id, item.id);
  }
  if (i.customId.startsWith('request:approve:') || i.customId.startsWith('request:reject:')) {
    if (!await isReviewer(i)) return i.reply({ content: 'Apenas a equipe avaliadora pode decidir.', ephemeral: true }); const [, action, id] = i.customId.split(':');
    if (action === 'reject') return i.showModal(makeModal(`request:reject:${id}`, 'NEGAR SOLICITAÇÃO', [para('reason', 'Motivo enviado ao streamer')]));
    return resolveRequest(client, i, id!, true);
  }
}

async function resolveRequest(client: Client, i: ButtonInteraction, id: string, approve: boolean, reason?: string) {
  if (!i.guild) return; const request = await prisma.staffRequest.findFirst({ where: { id, status: 'PENDING' }, include: { streamer: true } }); if (!request || request.reviewMessageId !== i.message.id) return i.reply({ content: 'Esta solicitação já foi analisada.', ephemeral: true });
  const done = await prisma.staffRequest.update({ where: { id }, data: { status: approve ? 'APPROVED' : 'REJECTED', reviewerId: i.user.id, reviewReason: reason, reviewedAt: new Date() } });
  if (approve) { const key = `${request.type.toLowerCase()}RoleId`, role = (await config(i.guild.id))[key]; if (typeof role === 'string') await i.guild.members.fetch(request.streamer.discordId).then(member => member.roles.add(role)).catch(() => undefined); }
  await sendDM(client, request.streamer.discordId, approve ? '✅ SOLICITAÇÃO APROVADA' : '❌ SOLICITAÇÃO NEGADA', approve ? `Sua solicitação ${request.type} foi aprovada.` : `Sua solicitação ${request.type} foi negada.\nMotivo: ${reason}`);
  await i.update({ embeds: [embed(approve ? '✅ SOLICITAÇÃO APROVADA' : '❌ SOLICITAÇÃO NEGADA', `Solicitante: <@${request.streamer.discordId}>\nResponsável: <@${i.user.id}>${reason ? `\nMotivo: ${reason}` : ''}`)], components: [] }); await audit(i.guild.id, `request.${request.type}.${approve ? 'approved' : 'rejected'}`, i.user.id, done.id);
}

async function handleModal(client: Client, i: ModalSubmitInteraction) {
  if (botOnlyMode && !i.customId.startsWith('form:reject:')) return i.reply({ content: '✅ Recebi sua resposta de demonstração. Este fluxo ainda não salva no banco.', ephemeral: true });
  if (!i.guildId || !i.guild) return i.reply({ content: 'Este fluxo precisa ser aberto no servidor.', ephemeral: true }); const guildId = i.guildId;
  if (i.customId === 'live:submit') {
    const link = validHttpUrl(i.fields.getTextInputValue('link')); if (!link) return i.reply({ content: 'Informe um link http(s) válido.', ephemeral: true });
    const result = await openLive(guildId, i.user.id, i.fields.getTextInputValue('name'), i.fields.getTextInputValue('city'), i.fields.getTextInputValue('title'), link);
    const target = (await config(guildId)).liveAnnouncementsChannelId;
    if (typeof target === 'string') { const channel = await client.channels.fetch(target).catch(() => null); if (channel?.isTextBased() && !channel.isDMBased()) { const msg = await channel.send({ embeds: [new EmbedBuilder().setColor(0xf00045).setTitle('🔴 AO VIVO AGORA').setDescription(`🟣 **${result.live.title}**\n\n<@${i.user.id}> está transmitindo!\n**Streamer:** ${result.streamer.displayName}\n**ID:** ${result.streamer.cityId}\n[▶ Assistir à live](${result.live.link})\n\nComeçou <t:${Math.floor(result.live.startedAt.getTime() / 1000)}:R>.`).setThumbnail(i.user.displayAvatarURL()).setFooter({ text: 'ESTÚDIO STREAMER • DISTRITO RP' })], allowedMentions: { users: [i.user.id] } }); await prisma.liveSession.update({ where: { id: result.live.id }, data: { announcementChannelId: msg.channelId, announcementMessageId: msg.id } }); } }
    await i.reply({ content: '🔴 Live registrada e publicada com nome, arroba, ID e link.', ephemeral: true }); return audit(guildId, 'live.started', i.user.id, result.live.id);
  }
  if (i.customId === 'metric:submit') {
    const minutes = Number(i.fields.getTextInputValue('minutes')); if (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440 || !i.channelId) return i.reply({ content: 'Informe minutos entre 1 e 1440 e inicie no canal do painel.', ephemeral: true });
    metricUploads.set(i.user.id, { name: i.fields.getTextInputValue('name'), cityId: i.fields.getTextInputValue('city'), minutes, channel: i.channelId, expires: Date.now() + 180_000 }); await i.reply({ content: 'Envie uma captura de tela como imagem neste canal dentro de **3 minutos**.', ephemeral: true }); setTimeout(() => { if ((metricUploads.get(i.user.id)?.expires ?? 0) <= Date.now()) metricUploads.delete(i.user.id); }, 180_000); return;
  }
  if (i.customId === 'absence:submit') {
    const [d, m, y] = i.fields.getTextInputValue('return').split('/').map(Number); const expectedReturn = new Date(y!, m! - 1, d!); if (expectedReturn < new Date() || expectedReturn.getDate() !== d) return i.reply({ content: 'Informe uma data futura no formato DD/MM/AAAA.', ephemeral: true });
    const streamer = await getOrCreateStreamer(guildId, i.user.id, i.user.username); if (await prisma.absence.findFirst({ where: { streamerId: streamer.id, status: 'ACTIVE' } })) return i.reply({ content: 'Você já tem uma ausência ativa.', ephemeral: true });
    const record = await prisma.absence.create({ data: { streamerId: streamer.id, reason: i.fields.getTextInputValue('reason'), expectedReturn } }); const role = (await config(guildId)).absentRoleId; if (typeof role === 'string') await i.guild.members.fetch(i.user.id).then(member => member.roles.add(role)).catch(() => undefined); await i.reply({ content: `Ausência registrada até <t:${Math.floor(expectedReturn.getTime() / 1000)}:D>.`, ephemeral: true }); return audit(guildId, 'absence.started', i.user.id, record.id);
  }
  if (i.customId.startsWith('request:submit:')) {
    const type = i.customId.split(':').at(-1) as 'CAM' | 'DV' | 'BONUS'; const streamer = await getOrCreateStreamer(guildId, i.user.id, i.user.username); const request = await prisma.staffRequest.create({ data: { streamerId: streamer.id, type, details: { reason: i.fields.getTextInputValue('reason') } } }); const channel = await reviewChannel(guildId, 'requestReviewChannelId'); const message = await channel.send({ embeds: [embed(`📨 SOLICITAÇÃO DE ${type}`, `<@${i.user.id}>\n${i.fields.getTextInputValue('reason')}`)], components: [new ActionRowBuilder<any>().addComponents(button(`request:approve:${request.id}`, 'Aprovar', ButtonStyle.Success, '✅'), button(`request:reject:${request.id}`, 'Negar', ButtonStyle.Danger, '✖️'))], allowedMentions: { users: [] } }); await prisma.staffRequest.update({ where: { id: request.id }, data: { reviewMessageId: message.id } }); return i.reply({ content: 'Solicitação encaminhada para avaliação.', ephemeral: true });
  }
  if (i.customId.startsWith('form:reject:')) {
    if (!await isReviewer(i)) return i.reply({ content: 'Apenas a equipe pode avaliar.', ephemeral: true }); const userId = i.customId.split(':').at(-1)!, reason = i.fields.getTextInputValue('reason');
    if (botOnlyMode) { const pending = demoApplications.get(userId); if (!pending) return i.reply({ content: 'Formulário demonstrativo já analisado.', ephemeral: true }); await i.deferReply({ ephemeral: true }); await sendDM(client, userId, '❌ FORMULÁRIO NÃO APROVADO', `Motivo: ${reason}`); if (i.channel?.isTextBased() && !i.channel.isDMBased()) { const message = await i.channel.messages.fetch(pending.reviewMessageId).catch(() => null); await message?.edit({ embeds: [embed('❌ FORMULÁRIO NEGADO', `<@${userId}>\nMotivo: ${reason}`)], components: [] }); } demoApplications.delete(userId); return i.editReply('Candidato notificado por DM.'); }
    const pending = await prisma.application.findFirst({ where: { guildId, applicantId: userId, status: 'PENDING' }, orderBy: { submittedAt: 'desc' } }); if (!pending) return i.reply({ content: 'Formulário já analisado.', ephemeral: true }); const done = await decideApplication(guildId, userId, i.user.id, false, reason); await sendDM(client, userId, '❌ FORMULÁRIO NÃO APROVADO', `Motivo: ${reason}`); await i.reply({ content: 'Candidato notificado por DM.', ephemeral: true }); if (pending.reviewMessageId && i.channel?.isTextBased() && !i.channel.isDMBased()) { const message = await i.channel.messages.fetch(pending.reviewMessageId).catch(() => null); await message?.edit({ embeds: [embed('❌ FORMULÁRIO NEGADO', `<@${userId}>\nMotivo: ${reason}`)], components: [] }); } return audit(guildId, 'application.rejected', i.user.id, done.id);
  }
  if (i.customId.startsWith('metric:reject:')) {
    if (!await isReviewer(i)) return i.reply({ content: 'Apenas a equipe pode avaliar.', ephemeral: true }); const id = i.customId.split(':').at(-1)!, reason = i.fields.getTextInputValue('reason'); const pending = await prisma.metricSubmission.findFirst({ where: { id, status: 'PENDING' } }); if (!pending) return i.reply({ content: 'Métrica já analisada.', ephemeral: true }); const done = await decideMetric(id, i.user.id, false, reason); await sendDM(client, done.streamer.discordId, '❌ MÉTRICA RECUSADA', `Motivo: ${reason}`); await i.reply({ content: 'Streamer notificado por DM.', ephemeral: true }); if (pending.reviewMessageId && i.channel?.isTextBased() && !i.channel.isDMBased()) { const msg = await i.channel.messages.fetch(pending.reviewMessageId).catch(() => null); await msg?.edit({ embeds: [embed('❌ MÉTRICA RECUSADA', `<@${done.streamer.discordId}>\nMotivo: ${reason}`)], components: [] }); } return;
  }
  if (i.customId.startsWith('request:reject:')) {
    if (!await isReviewer(i)) return i.reply({ content: 'Apenas a equipe pode avaliar.', ephemeral: true }); const id = i.customId.split(':').at(-1)!; const request = await prisma.staffRequest.findFirst({ where: { id, status: 'PENDING' }, include: { streamer: true } }); if (!request) return i.reply({ content: 'Solicitação já analisada.', ephemeral: true }); const reason = i.fields.getTextInputValue('reason'); const done = await prisma.staffRequest.update({ where: { id }, data: { status: 'REJECTED', reviewerId: i.user.id, reviewReason: reason, reviewedAt: new Date() } }); await sendDM(client, request.streamer.discordId, '❌ SOLICITAÇÃO NEGADA', `Motivo: ${reason}`); await i.reply({ content: 'Solicitante notificado por DM.', ephemeral: true }); if (request.reviewMessageId && i.channel?.isTextBased() && !i.channel.isDMBased()) { const msg = await i.channel.messages.fetch(request.reviewMessageId).catch(() => null); await msg?.edit({ embeds: [embed('❌ SOLICITAÇÃO NEGADA', `<@${request.streamer.discordId}>\nMotivo: ${reason}`)], components: [] }); } return audit(guildId, 'request.rejected', i.user.id, done.id);
  }
  if (i.customId === 'ticket:add-member') { if (!await isReviewer(i)) return i.reply({ content: 'Apenas equipe pode adicionar membros.', ephemeral: true }); const member = await i.guild.members.fetch(i.fields.getTextInputValue('id').replace(/\D/g, '')).catch(() => null); if (!member || !i.channel || i.channel.type !== ChannelType.GuildText) return i.reply({ content: 'Membro ou ticket inválido.', ephemeral: true }); await i.channel.permissionOverwrites.edit(member.id, { ViewChannel: true, SendMessages: true, ReadMessageHistory: true, AttachFiles: true }); return i.reply({ content: `${member} adicionado ao ticket.`, ephemeral: true }); }
}

async function handleConfig(client: Client, i: ChatInputCommandInteraction) {
  if (!i.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) return i.reply({ content: 'Somente administradores podem configurar os painéis.', ephemeral: true }); if (!i.guildId || !i.guild) return i.reply({ content: 'Use no servidor.', ephemeral: true }); const guildId = i.guildId, sub = i.options.getSubcommand(), group = i.options.getSubcommandGroup(false);
  if (group === 'publicar') { const kind = sub.toUpperCase().replaceAll('-', '_') as typeof publicPanelKinds[number]; if (!(publicPanelKinds as readonly string[]).includes(kind)) return i.reply({ content: 'Painel inválido.', ephemeral: true }); const channel = i.options.getChannel('canal', true); await publishPanel(client, guildId, kind, channel.id); return i.reply({ content: `**${panelTitles[kind]}** publicado/atualizado em ${channel}.`, ephemeral: true }); }
  if (sub === 'definir-painel') { const kind = i.options.getString('painel', true) as typeof publicPanelKinds[number], channel = i.options.getChannel('canal', true), saved = await config(guildId); await setConfig(guildId, 'panelChannels', { ...((saved.panelChannels ?? {}) as object), [kind]: channel.id }); await publishPanel(client, guildId, kind, channel.id); return i.reply({ content: `**${panelTitles[kind]}** publicado e vinculado em ${channel}.`, ephemeral: true }); }
  if (sub === 'editar-texto') { const kind = i.options.getString('painel', true) as typeof publicPanelKinds[number], title = i.options.getString('titulo', true), body = i.options.getString('texto', true); await setPanelText(guildId, kind, title, body); const row = await prisma.panelContent.findUnique({ where: { guildId_kind: { guildId, kind } } }); if (row?.channelId) await publishPanel(client, guildId, kind, row.channelId); return i.reply({ content: `Texto de **${title}** salvo.`, ephemeral: true }); }
  if (sub === 'meta') { await setGoals(guildId, i.options.getNumber('semanal', true), i.options.getNumber('mensal', true), i.options.getNumber('premio', true)); return i.reply({ content: 'Metas salvas.', ephemeral: true }); }
  if (sub === 'cargo') { const key = i.options.getString('chave', true), id = i.options.getString('id', true), role = await i.guild.roles.fetch(id).catch(() => null); if (!role) return i.reply({ content: 'Cargo não encontrado.', ephemeral: true }); await setConfig(guildId, key, role.id); return i.reply({ content: `Cargo **${role.name}** salvo.`, ephemeral: true }); }
  if (sub === 'canal') { const key = i.options.getString('chave', true), channel = i.options.getChannel('destino', true); await setConfig(guildId, key, channel.id); return i.reply({ content: `Destino **${key}** salvo como ${channel}.`, ephemeral: true }); }
  if (sub === 'publicar-todos') { await i.deferReply({ ephemeral: true }); const saved = await config(guildId), map = (saved.panelChannels ?? {}) as Record<string, string>; let count = 0; const missing: string[] = []; for (const kind of publicPanelKinds) { const id = map[kind]; if (!id) { missing.push(panelTitles[kind]); continue; } await publishPanel(client, guildId, kind, id); count++; } return i.editReply(`Atualizados **${count}** painéis.${missing.length ? ` Sem canal: ${missing.join(', ')}.` : ''}`); }
  return i.reply({ content: 'Ação desconhecida.', ephemeral: true });
}

export function registerInteractions(client: Client) {
  client.on(Events.InteractionCreate, async interaction => {
    try { if (interaction.isButton()) await handleButton(client, interaction); else if (interaction.isModalSubmit()) await handleModal(client, interaction); else if (interaction.isChatInputCommand() && interaction.commandName === 'config') { if (botOnlyMode) await interaction.reply({ content: 'A configuração administrativa será habilitada quando o banco estiver configurado.', ephemeral: true }); else await handleConfig(client, interaction); } }
    catch (error) { console.error('Interaction error:', error); if (interaction.isRepliable()) { const text = error instanceof Error ? error.message : 'Erro inesperado.'; if (interaction.replied || interaction.deferred) await interaction.followUp({ content: text, ephemeral: true }).catch(() => undefined); else await interaction.reply({ content: text, ephemeral: true }).catch(() => undefined); } }
  });
  client.on(Events.MessageCreate, async message => {
    if (message.author.bot) return;
    try {
      const run = forms.get(message.author.id);
      if (run && message.channel.isDMBased()) {
        if (Date.now() - run.last > 600_000) { forms.delete(message.author.id); await prisma.application.delete({ where: { id: run.id } }); return message.reply('Formulário expirado. Abra o painel para iniciar novamente.'); }
        if (message.content.trim().toLowerCase() === 'cancelar') { forms.delete(message.author.id); await prisma.application.delete({ where: { id: run.id } }); return message.reply('Formulário cancelado.'); }
        if (run.step === 10) { const file = message.attachments.find(a => a.contentType?.startsWith('image/')); if (!file) return message.reply('Anexe uma imagem de perfil.'); run.answers.push(file.url); }
        else { const answer = message.content.trim(); if (!answer) return message.reply('Escreva sua resposta.'); if (run.step === 2 && !validHttpUrl(answer)) return message.reply('Envie um link http(s) válido.'); run.answers.push(answer); }
        run.step++; if (run.step < questions.length) return askQuestion(client, message.author.id); await submitForm(client, env.DISCORD_GUILD_ID, message.author.id, run); return message.reply('✅ Formulário encaminhado para análise.');
      }
      const pending = metricUploads.get(message.author.id);
      if (pending && message.guild && pending.channel === message.channelId) {
        if (Date.now() > pending.expires) { metricUploads.delete(message.author.id); return message.reply('Prazo de 3 minutos encerrado. Abra novamente o painel de métricas.'); }
        const image = message.attachments.find(a => a.contentType?.startsWith('image/')); if (!image) return message.reply('Anexe a captura como imagem.');
        const streamer = await getOrCreateStreamer(message.guild.id, message.author.id, pending.name); const metric = await prisma.metricSubmission.create({ data: { streamerId: streamer.id, displayName: pending.name, cityId: pending.cityId, durationMinutes: pending.minutes, proofUrl: image.url } }); const channel = await reviewChannel(message.guild.id, 'metricReviewChannelId'); const review = await channel.send({ embeds: [embed('📊 MÉTRICA AGUARDANDO APROVAÇÃO', `<@${message.author.id}>\n**${pending.name}** • ID ${pending.cityId}\n**${Math.floor(pending.minutes / 60)}h ${pending.minutes % 60}min**`).setImage(image.url)], components: [new ActionRowBuilder<any>().addComponents(button(`metric:approve:${metric.id}`, 'Aprovar', ButtonStyle.Success, '✅'), button(`metric:reject:${metric.id}`, 'Recusar', ButtonStyle.Danger, '✖️'))], allowedMentions: { users: [] } }); await prisma.metricSubmission.update({ where: { id: metric.id }, data: { reviewMessageId: review.id } }); metricUploads.delete(message.author.id); return message.reply('✅ Métrica encaminhada para aprovação. Só horas aprovadas entram nos totais.');
      }
    } catch (error) { console.error('MessageCreate error:', error); }
  });
}
