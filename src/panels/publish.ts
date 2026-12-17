import { ActionRowBuilder, AttachmentBuilder, ButtonBuilder, ButtonStyle, ChannelType, Client, ComponentType, MessageFlags } from 'discord.js';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { dbPayload, dbResult, supabase } from '../db';
import { brand } from '../config';
import { panelCopy, panelTitles } from './content';
import { button, imageFile, linkButton, row } from '../lib/ui';

export const publicPanelKinds = ['REQUIREMENTS', 'BENEFITS', 'RULES', 'VOUCHER_RULES', 'APPLICATION', 'LIVE', 'METRICS', 'ABSENCE', 'CAM_REQUEST', 'DV_REQUEST', 'BONUS_REQUEST', 'TICKETS', 'RANKING'] as const;
export type PublicPanelKind = typeof publicPanelKinds[number];

const panelChannelEnv: Record<PublicPanelKind, string> = {
  REQUIREMENTS: 'CHANNEL_REQUIREMENTS_PANEL_ID', BENEFITS: 'CHANNEL_BENEFITS_PANEL_ID',
  RULES: 'CHANNEL_RULES_PANEL_ID', VOUCHER_RULES: 'CHANNEL_VOUCHER_RULES_PANEL_ID',
  APPLICATION: 'CHANNEL_FORM_PANEL_ID', LIVE: 'CHANNEL_LIVE_PANEL_ID', METRICS: 'CHANNEL_METRICS_PANEL_ID',
  ABSENCE: 'CHANNEL_ABSENCE_PANEL_ID', CAM_REQUEST: 'CHANNEL_CAM_PANEL_ID',
  DV_REQUEST: 'CHANNEL_DV_PANEL_ID', BONUS_REQUEST: 'CHANNEL_BONUS_PANEL_ID',
  TICKETS: 'CHANNEL_TICKET_PANEL_ID', RANKING: 'CHANNEL_RANKING_PANEL_ID',
};
const panelNavigation: Partial<Record<PublicPanelKind, Array<[PublicPanelKind, string, string]>>> = {
  REQUIREMENTS: [['BENEFITS', 'Benefícios', '🎁'], ['RULES', 'Regras & Metas', '📜'], ['APPLICATION', 'Formulário', '📝']],
  BENEFITS: [['REQUIREMENTS', 'Requisitos', '📋'], ['RULES', 'Regras & Metas', '📜'], ['APPLICATION', 'Formulário', '📝']],
  RULES: [['REQUIREMENTS', 'Requisitos', '📋'], ['VOUCHER_RULES', 'Regras Voucher', '🧧'], ['APPLICATION', 'Formulário', '📝']],
  VOUCHER_RULES: [['RULES', 'Regras & Metas', '📜'], ['BENEFITS', 'Benefícios', '🎁'], ['APPLICATION', 'Formulário', '📝']],
  APPLICATION: [['REQUIREMENTS', 'Requisitos', '📋'], ['BENEFITS', 'Benefícios', '🎁'], ['RULES', 'Regras & Metas', '📜'], ['VOUCHER_RULES', 'Voucher', '🧧']],
  LIVE: [['METRICS', 'Métricas', '📊'], ['ABSENCE', 'Ausência', '🌙']],
  METRICS: [['LIVE', 'Estou On', '🔴'], ['RANKING', 'Ranking', '🏆']],
  ABSENCE: [['LIVE', 'Estou On', '🔴'], ['METRICS', 'Métricas', '📊']],
  CAM_REQUEST: [['REQUIREMENTS', 'Requisitos', '📋'], ['APPLICATION', 'Formulário', '📝']],
  DV_REQUEST: [['REQUIREMENTS', 'Requisitos', '📋'], ['APPLICATION', 'Formulário', '📝']],
  BONUS_REQUEST: [['BENEFITS', 'Benefícios', '🎁'], ['APPLICATION', 'Formulário', '📝']],
};

async function panelControls(guildId: string, kind: PublicPanelKind) {
  const saved = await dbResult<any>(supabase.from('guild_configs').select('values').eq('guild_id', guildId).maybeSingle());
  const savedChannels = ((saved?.values as Record<string, unknown> | undefined)?.panelChannels ?? {}) as Record<string, string>;
  const actions: ButtonBuilder[] = [];
  switch (kind) {
    case 'APPLICATION': actions.push(button('form:start', 'Iniciar Formulário', ButtonStyle.Primary, '📝')); break;
    case 'LIVE': actions.push(button('live:start', 'Estou On', ButtonStyle.Success, '🔴'), button('live:stop', 'Encerrar Live', ButtonStyle.Secondary, '⏹️')); break;
    case 'METRICS': actions.push(button('metric:start', 'Métricas • Lives', ButtonStyle.Primary, '📊'), button('influencer:start', 'Influencer • Posts', ButtonStyle.Secondary, '📸')); break;
    case 'RANKING': actions.push(button('ranking:show', 'Ver Ranking', ButtonStyle.Primary, '🏆')); break;
    case 'ABSENCE': actions.push(button('absence:start', 'Registrar Ausência', ButtonStyle.Secondary, '🌙')); break;
    case 'CAM_REQUEST': actions.push(button('request:CAM', 'Solicitar Cam', ButtonStyle.Secondary, '🎥')); break;
    case 'DV_REQUEST': actions.push(button('request:DV', 'Solicitar DV', ButtonStyle.Secondary, '🚘')); break;
    case 'BONUS_REQUEST': actions.push(button('request:BONUS', 'Solicitar Bonificação', ButtonStyle.Secondary, '🎁')); break;
    case 'TICKETS': actions.push(button('ticket:SUPPORT', 'Suporte', ButtonStyle.Secondary, '🛠️'), button('ticket:QUESTIONS', 'Dúvidas', ButtonStyle.Secondary, '❔')); break;
  }
  const links = (panelNavigation[kind] ?? []).flatMap(([target, label, emoji]) => {
    const targetChannel = savedChannels[target] ?? process.env[panelChannelEnv[target]];
    return targetChannel && !targetChannel.includes('[INSERIR')
      ? [linkButton(`https://discord.com/channels/${guildId}/${targetChannel}`, label, emoji)] : [];
  });
  if (kind === 'APPLICATION' && actions.length && links.length) return [row(actions[0]!, links[0]!), row(...links.slice(1))];
  if (kind === 'METRICS' && actions.length) return [row(actions[0]!), row(...actions.slice(1), ...links)];
  const components = [...actions, ...links];
  const rows: ActionRowBuilder<ButtonBuilder>[] = [];
  for (let index = 0; index < components.length; index += 5) rows.push(row(...components.slice(index, index + 5)));
  return rows;
}

function fallbackBody(kind: PublicPanelKind): string {
  const fromDb = panelCopy[kind as keyof typeof panelCopy];
  if (fromDb) return fromDb;
  const copy: Record<PublicPanelKind, string> = {
    REQUIREMENTS: '', BENEFITS: '', RULES: '', VOUCHER_RULES: '',
    APPLICATION: '✨ **Sua próxima história na Distrito começa aqui.**\n\nConte pra gente quem você é como criador, mostre seu perfil e aguarde a avaliação da equipe. O formulário é respondido no privado do Discord.\n\nAntes de começar, consulte os botões de **Requisitos**, **Benefícios**, **Regras & Metas** e **Voucher** logo abaixo.',
    LIVE: 'Clique em **Estou On** para informar seu nome, ID na cidade e link da live. A divulgação será publicada neste canal com seu arroba. Use **Encerrar Live** ao terminar.',
    METRICS: 'Registre a live pelo botão **Métricas • Lives** em um único formulário: data/início, finalização/duração, média/visualizações, link e **comprovante obrigatório**. Anexe a foto/print no próprio formulário antes de enviar. Só depois do envio completo a equipe recebe a métrica para aprovar. Use **Influencer • Posts** para publicações e **Estou On** para anunciar uma live.',
    ABSENCE: 'Avise o motivo e a previsão de retorno. O período registrado será considerado ao acompanhar suas metas.',
    CAM_REQUEST: 'Use este painel para solicitar acesso a Cam. A equipe analisa o pedido e envia a decisão por mensagem privada.',
    DV_REQUEST: 'Use este painel para solicitar DV. A equipe analisa o pedido e envia a decisão por mensagem privada.',
    BONUS_REQUEST: 'Use este painel para solicitar bonificação. A equipe analisa o pedido e envia a decisão por mensagem privada.',
    TICKETS: 'Escolha **Suporte** ou **Dúvidas** para abrir seu canal privado. Os botões de atendimento ficam dentro do painel.',
    RANKING: 'Acompanhe aqui o total de horas aprovadas e os destaques da semana e do mês.',
  };
  return copy[kind];
}

function panelImage(kind: PublicPanelKind) {
  const key = kind === 'REQUIREMENTS' ? 'ASSET_REQUIREMENTS_PATH' : kind === 'BENEFITS' ? 'ASSET_BENEFITS_PATH' :
    kind === 'RULES' ? 'ASSET_RULES_PATH' : kind === 'VOUCHER_RULES' ? 'ASSET_VOUCHER_RULES_PATH' :
      kind === 'RANKING' ? 'ASSET_RANKING_PATH' : kind === 'APPLICATION' ? 'ASSET_FORM_BANNER_PATH' :
        kind === 'LIVE' ? 'ASSET_LIVE_PATH' : kind === 'METRICS' ? 'ASSET_METRICS_PATH' :
          kind === 'ABSENCE' ? 'ASSET_ABSENCE_PATH' : kind === 'CAM_REQUEST' ? 'ASSET_CAM_REQUEST_PATH' :
            kind === 'DV_REQUEST' ? 'ASSET_DV_REQUEST_PATH' : kind === 'BONUS_REQUEST' ? 'ASSET_BONUS_REQUEST_PATH' :
            kind === 'TICKETS' ? 'ASSET_TICKETS_PATH' : '';
  if (!key) return null;
  const candidate = process.env[key];
  if (!candidate || candidate.includes('[INSERIR')) return null;
  const fullPath = resolve(candidate);
  return existsSync(fullPath) ? { fullPath, name: fullPath.split(/[\\/]/).pop()! } : null;
}

export async function publishPanel(client: Client, guildId: string, kind: PublicPanelKind, channelId: string) {
  const channel = await client.channels.fetch(channelId);
  if (!channel || channel.type !== ChannelType.GuildText) throw new Error('Escolha um canal de texto deste servidor.');
  if (channel.guildId !== guildId) throw new Error('O canal escolhido pertence a outro servidor.');
  const saved = await dbResult<any>(supabase.from('panel_contents').select('*').eq('guild_id', guildId).eq('kind', kind).maybeSingle());
  const image = panelImage(kind);
  const files: AttachmentBuilder[] = [];
  const imageUrl = image ? `attachment://${image.name}` : saved?.imageUrl;
  if (image) files.push(imageFile(image.fullPath, image.name));
  const logoPath = process.env.ASSET_LOGO_PATH;
  let logoUrl: string | undefined;
  if (logoPath && !logoPath.includes('[INSERIR')) {
    const fullLogo = resolve(logoPath);
    if (existsSync(fullLogo)) { const logoName = fullLogo.split(/[\\/]/).pop()!; logoUrl = `attachment://${logoName}`; files.push(imageFile(fullLogo, logoName)); }
  }
  const title = saved?.title ?? panelTitles[kind];
  const oldMetricsBody = 'Informe seu nome, ID e duração em horas e minutos. Anexe o print da transmissão no formulário. A imagem e os dados seguem para aprovação; só horas aprovadas entram nas metas e no ranking.';
  const previousMetricsBody = 'Registre sua atividade pela categoria correspondente: **Lives • Streamer**, **Posts • Influencer** ou **Views**. Lives e posts têm filas de aprovação próprias; views geram bonificação separada. Os ganhos aprovados aparecem no seu painel pessoal e no painel da equipe.';
  const lastDefaultMetricsBody = 'Registre suas lives em **Métricas • Lives** e publicações em **Influencer • Posts**. Para anunciar uma transmissão ao vivo no Discord, use **Estou On**. O formulário da live pede data, início, finalização, horas, média de espectadores, visualizações, link e comprovante obrigatório.';
  const oneStageMetricsBody = 'Registre suas lives em **Métricas • Lives** e publicações em **Influencer • Posts**. Para anunciar uma transmissão ao vivo no Discord, use **Estou On**. O formulário da live pede data, início, finalização, duração, média de espectadores, visualizações, link e comprovante obrigatório.';
  const previousTwoStepBody = typeof saved?.body === 'string' && saved.body.includes('Na etapa 2, informe as visualizações e anexe a foto obrigatória');
  const refreshDefaultBody = kind === 'METRICS' && (!saved?.body || saved.body === oldMetricsBody || saved.body === previousMetricsBody || saved.body === lastDefaultMetricsBody || saved.body === oneStageMetricsBody || previousTwoStepBody)
    || kind === 'REQUIREMENTS' && typeof saved?.body === 'string' && saved.body.startsWith('📽️ **PROGRAMA DE VOUCHERS — CRIADORES DISTRITO RP**') && !saved.body.includes('Meta mensal para solicitar voucher')
    || kind === 'VOUCHER_RULES' && typeof saved?.body === 'string' && saved.body.startsWith('🧧 **REGRAS DE USO DO VOUCHER**') && !saved.body.includes('Crédito por dia');
  const body = refreshDefaultBody ? fallbackBody(kind) : saved?.body ?? fallbackBody(kind);
  const inner: any[] = [
    { type: ComponentType.Section, components: [{ type: ComponentType.TextDisplay, content: `# ${title}\n**${brand.name}**` }], ...(logoUrl ? { accessory: { type: ComponentType.Thumbnail, media: { url: logoUrl }, description: 'Logo oficial do Estúdio Streamer Distrito RP' } } : {}) },
    { type: ComponentType.Separator, divider: true, spacing: 2 },
    { type: ComponentType.TextDisplay, content: body },
  ];
  if (imageUrl) inner.push({ type: ComponentType.MediaGallery, items: [{ media: { url: imageUrl }, description: title }] });
  inner.push({ type: ComponentType.TextDisplay, content: '-# DISTRITO RP • COMUNIDADE DE CRIADORES' });
  inner.push({ type: ComponentType.Separator, divider: true, spacing: 1 });
  inner.push(...(await panelControls(guildId, kind)).map(actionRow => actionRow.toJSON()));
  const container = { type: ComponentType.Container, accent_color: brand.color, components: inner };
  const payload: any = { flags: MessageFlags.IsComponentsV2, components: [container], files, embeds: [], content: '' };
  const recent = await channel.messages.fetch({ limit: 30 });
  const old = recent.find(message => message.author.id === client.user?.id && (
    message.embeds[0]?.footer?.text === 'ESTÚDIO STREAMER • DISTRITO RP' && message.embeds[0]?.title === title ||
    message.flags.has(MessageFlags.IsComponentsV2) && JSON.stringify(message.components).includes(title)
  ));
  const message = old ? await old.edit(payload) : await channel.send(payload);
  // Sempre inclua a chave composta no upsert; sem guild_id/kind o PostgREST tenta inserir uma linha inválida.
  const persisted = { guildId, kind, title: saved?.title ?? panelTitles[kind], body: refreshDefaultBody ? fallbackBody(kind) : saved?.body ?? fallbackBody(kind), channelId, messageId: message.id, ...(saved?.imageUrl ? { imageUrl: saved.imageUrl } : {}) };
  await dbResult(supabase.from('panel_contents').upsert(dbPayload(persisted), { onConflict: 'guild_id,kind' }).select('*').single());
  return message;
}
