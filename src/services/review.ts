import { GuildMember } from 'discord.js';
import { prisma } from '../db';

export type StreamerLevel = 'LEVEL_1' | 'LEVEL_2' | 'LEVEL_3' | 'LEVEL_4';

export async function decideApplication(guildId: string, applicantId: string, reviewerId: string, approve: boolean, reason?: string, level?: StreamerLevel) {
  return prisma.$transaction(async tx => {
    const application = await tx.application.findFirst({ where: { guildId, applicantId, status: 'PENDING' }, orderBy: { submittedAt: 'desc' } });
    if (!application) throw new Error('Não há formulário pendente desta pessoa.');
    const updated = await tx.application.update({ where: { id: application.id }, data: { status: approve ? 'APPROVED' : 'REJECTED', reviewerId, reviewReason: approve ? null : reason, reviewedAt: new Date() } });
    if (approve) {
      if (!level) throw new Error('Escolha o nível do streamer antes de aprovar.');
      const answers = Array.isArray(application.answers) ? application.answers : [];
      const displayName = typeof answers[0] === 'string' ? answers[0].slice(0, 80) : undefined;
      const cityId = typeof answers[5] === 'string' ? answers[5].slice(0, 80) : undefined;
      await tx.streamer.upsert({ where: { guildId_discordId: { guildId, discordId: applicantId } }, create: { guildId, discordId: applicantId, displayName, cityId, level, active: true, approvedAt: new Date() }, update: { displayName, cityId, level, active: true, approvedAt: new Date() } });
    }
    return updated;
  });
}

export async function decideMetric(messageId: string, reviewerId: string, approve: boolean, reason?: string) {
  return prisma.$transaction(async tx => {
    const item = await tx.metricSubmission.findFirst({ where: { id: messageId, status: 'PENDING' }, include: { streamer: true } });
    if (!item) throw new Error('Esta métrica já foi analisada ou não está disponível.');
    return tx.metricSubmission.update({ where: { id: item.id }, data: { status: approve ? 'APPROVED' : 'REJECTED', reviewerId, reviewReason: approve ? null : reason, reviewedAt: new Date() }, include: { streamer: true } });
  });
}

export async function applyConfiguredStreamerRole(member: GuildMember, level: StreamerLevel, displayName: string) {
  const config = await prisma.guildConfig.findUnique({ where: { guildId: member.guild.id } });
  const values = (config?.values ?? {}) as Record<string, unknown>;
  const roleKey: Record<StreamerLevel, string> = {
    LEVEL_1: 'streamerLevel1RoleId', LEVEL_2: 'streamerLevel2RoleId',
    LEVEL_3: 'streamerLevel3RoleId', LEVEL_4: 'streamerLevel4RoleId',
  };
  const chosen = values[roleKey[level]];
  if (typeof chosen !== 'string' || !chosen) throw new Error(`Configure o cargo ${level.replace('_', ' ')} em /config cargo antes de aprovar.`);
  const allRoleIds = ['streamerLevel1RoleId', 'streamerLevel2RoleId', 'streamerLevel3RoleId', 'streamerLevel4RoleId']
    .map(key => values[key]).filter((value): value is string => typeof value === 'string' && Boolean(value));
  const toRemove = allRoleIds.filter(id => id !== chosen && member.roles.cache.has(id));
  if (toRemove.length) await member.roles.remove(toRemove, 'Atualização do nível de streamer');
  await member.roles.add(chosen, 'Formulário de streamer aprovado');
  const levelNumber = level.slice(-1);
  const nickname = `STREAMER ${levelNumber} | ${displayName}`.slice(0, 32);
  await member.setNickname(nickname, 'Formulário de streamer aprovado');
}
