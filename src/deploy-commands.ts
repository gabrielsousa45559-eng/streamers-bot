import 'dotenv/config';
import { REST, Routes, SlashCommandBuilder, ChannelType } from 'discord.js';
import { publicPanelKinds } from './panels/publish';

const labels: Record<(typeof publicPanelKinds)[number], string> = {
  REQUIREMENTS: 'Requisitos', BENEFITS: 'Benefícios', RULES: 'Regras e Metas', VOUCHER_RULES: 'Regras de Voucher',
  APPLICATION: 'Formulário de Streamer', LIVE: 'Estou On / Encerrar Live', METRICS: 'Métricas e Ranking',
  ABSENCE: 'Ausência', CAM_REQUEST: 'Pedido de Cam', DV_REQUEST: 'Pedido de DV', BONUS_REQUEST: 'Pedido de Bonificação',
  TICKETS: 'Tickets: Suporte e Dúvidas', RANKING: 'Ranking',
};
const commands = [
  new SlashCommandBuilder().setName('config').setDescription('Configurar e publicar os painéis permanentes do Distrito RP')
    .addSubcommandGroup(group => {
      group.setName('publicar').setDescription('Publicar ou atualizar um painel');
      for (const kind of publicPanelKinds) {
        const commandName = kind === 'METRICS' ? 'metricas' : kind.toLowerCase().replaceAll('_', '-');
        group.addSubcommand(sub => sub.setName(commandName).setDescription(`Painel: ${labels[kind]}`).addChannelOption(option => option.setName('canal').setDescription('Canal onde fica este painel').setRequired(true).addChannelTypes(ChannelType.GuildText)));
      }
      return group;
    })
    .addSubcommand(sub => sub.setName('editar-texto').setDescription('Altera texto de um painel (Staff)').addStringOption(option => option.setName('painel').setDescription('Qual painel').setRequired(true).addChoices(...publicPanelKinds.map(kind => ({ name: labels[kind], value: kind })))).addStringOption(option => option.setName('titulo').setDescription('Novo título').setRequired(true).setMaxLength(256)).addStringOption(option => option.setName('texto').setDescription('Novo corpo do painel').setRequired(true).setMaxLength(4000)))
    .addSubcommand(sub => sub.setName('meta').setDescription('Ajustar metas em horas (Staff)').addNumberOption(option => option.setName('semanal').setDescription('Meta semanal').setMinValue(0).setRequired(true)).addNumberOption(option => option.setName('mensal').setDescription('Meta mensal').setMinValue(0).setRequired(true)).addNumberOption(option => option.setName('premio').setDescription('Mínimo mensal para concorrer').setMinValue(0).setRequired(true)))
    .addSubcommand(sub => sub.setName('cargo').setDescription('Configura cargos do bot com IDs (Staff)').addStringOption(option => option.setName('chave').setDescription('Nome da configuração').setRequired(true).setChoices({ name: 'Revisor', value: 'reviewerRoleId' }, { name: 'Criador Veterano • Level 4', value: 'streamerLevel4RoleId' }, { name: 'Criador Veterano • Level 3', value: 'streamerLevel3RoleId' }, { name: 'Streamer Iniciante • Level 2', value: 'streamerLevel2RoleId' }, { name: 'Streamer Iniciante • Level 1', value: 'streamerLevel1RoleId' }, { name: 'Influencer', value: 'influencerRoleId' }, { name: 'Coringa • Acesso geral streamer', value: 'generalStreamerRoleId' }, { name: 'Cam', value: 'camRoleId' }, { name: 'DV', value: 'dvRoleId' }, { name: 'Bonificação', value: 'bonusRoleId' }, { name: 'Ausente', value: 'absentRoleId' }, { name: 'Prêmio mensal', value: 'monthlyAwardRoleId' })).addStringOption(option => option.setName('id').setDescription('ID do cargo Discord').setRequired(true)))
    .addSubcommand(sub => sub.setName('canal').setDescription('Configura destinos e categorias por ID (Staff)').addStringOption(option => option.setName('chave').setDescription('Nome da configuração').setRequired(true).setChoices({ name: 'Revisão de formulários', value: 'formReviewChannelId' }, { name: 'Formulários aprovados', value: 'formApprovedChannelId' }, { name: 'Anúncios Estou On', value: 'liveAnnouncementsChannelId' }, { name: 'Revisão de métricas • Lives', value: 'metricReviewChannelId' }, { name: 'Aprovadas • Lives', value: 'metricApprovedChannelId' }, { name: 'Revisão • Influencer', value: 'influencerReviewChannelId' }, { name: 'Aprovadas • Influencer', value: 'influencerApprovedChannelId' }, { name: 'Revisão • Views', value: 'viewsReviewChannelId' }, { name: 'Aprovadas • Views', value: 'viewsApprovedChannelId' }, { name: 'Revisão de solicitações', value: 'requestReviewChannelId' }, { name: 'Canal de ausências', value: 'absenceLogChannelId' }, { name: 'Categoria de tickets', value: 'ticketCategoryId' }, { name: 'Log do bot', value: 'botLogChannelId' }, { name: 'Log de saída', value: 'leaveLogChannelId' }, { name: 'Log de entrada', value: 'joinLogChannelId' }, { name: 'Log de métricas', value: 'metricLogChannelId' }, { name: 'Log de tickets', value: 'ticketLogChannelId' }, { name: 'Log de boosts', value: 'boostLogChannelId' }, { name: 'Log de mensagens', value: 'messageLogChannelId' })).addChannelOption(option => option.setName('destino').setDescription('Canal/categoria Discord').setRequired(true).addChannelTypes(ChannelType.GuildText, ChannelType.GuildCategory)))
    .addSubcommand(sub => sub.setName('definir-painel').setDescription('Vincula um painel a seu canal permanente (Staff)').addStringOption(option => option.setName('painel').setDescription('Qual painel').setRequired(true).addChoices(...publicPanelKinds.map(kind => ({ name: labels[kind], value: kind })))).addChannelOption(option => option.setName('canal').setDescription('Canal do painel').setRequired(true).addChannelTypes(ChannelType.GuildText)))
    .addSubcommand(sub => sub.setName('publicar-todos').setDescription('Publica/atualiza todos os painéis a partir dos canais configurados'))
    .toJSON(),
];

async function main() {
  const { DISCORD_TOKEN, DISCORD_CLIENT_ID, DISCORD_GUILD_ID } = process.env;
  if (!DISCORD_TOKEN || !DISCORD_CLIENT_ID || !DISCORD_GUILD_ID) throw new Error('Configure DISCORD_TOKEN, DISCORD_CLIENT_ID e DISCORD_GUILD_ID.');
  const rest = new REST({ version: '10' }).setToken(DISCORD_TOKEN);
  await rest.put(Routes.applicationGuildCommands(DISCORD_CLIENT_ID, DISCORD_GUILD_ID), { body: commands });
  console.log('Comando administrativo /config publicado. Os fluxos de usuários são operados pelos painéis com botões.');
}
void main().catch(error => { console.error(error); process.exitCode = 1; });
