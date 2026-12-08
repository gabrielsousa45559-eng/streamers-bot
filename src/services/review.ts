import { and } from '@prisma/orm-postgres/orm-client';
import { db, orm } from '../db';
import type { GuildMember } from 'discord.js';

export type StreamerLevel = 'LEVEL_1' | 'LEVEL_2' | 'LEVEL_3' | 'LEVEL_4';

export async function decideApplication(guildId: string, applicantId: string, reviewerId: string, approve: boolean, reason?: string, level?: StreamerLevel) {
  return db.transaction(async tx => {
    const application = await tx.orm.public.Application
      .where({ guildId, applicantId, status: 'PENDING' })
      .orderBy((a) => a.submittedAt.desc())
      .first();
    if (!application) throw new Error('Não há formulário pendente desta pessoa.');
    const updated = await tx.orm.public.Application.where({ id: application.id }).update({ status: approve ? 'APPROVED' : 'REJECTED', reviewerId, reviewReason: approve ? null : reason, reviewedAt: new Date() });
    if (approve) {
      if (!level) throw new Error('Escolha o nível do streamer antes de aprovar.');
      const answers = Array.isArray(application.answers) ? application.answers : [];
      const displayName = typeof answers[0] === 'string' ? answers[0].slice(0, 80) : undefined;
      const cityId = typeof answers[5] === 'string' ? answers[5].slice(0, 80) : undefined;
      const profile = await tx.orm.public.Streamer.where((s) => and(s.guildId.eq(guildId), s.discordId.eq(applicantId))).first();
      const data = { displayName, cityId, level, active: true, approvedAt: new Date() };
      if (profile) await tx.orm.public.Streamer.where({ id: profile.id }).update(data);
      else await tx.orm.public.Streamer.create({ guildId, discordId: applicantId, ...data });
    }
    return updated!;
  });
}

export async function decideMetric(messageId: string, reviewerId: string, approve: boolean, reason?: string) {
  return (await db.transaction(async tx => {
    const item = await tx.orm.public.MetricSubmission
      .where((m) => and(m.id.eq(messageId), m.status.eq('PENDING')))
      .first();
    if (!item) throw new Error('Esta métrica já foi analisada ou não está disponível.');
    await tx.orm.public.MetricSubmission.where({ id: item.id }).update({ status: approve ? 'APPROVED' : 'REJECTED', reviewerId, reviewReason: approve ? null : reason, reviewedAt: new Date() });
    return tx.orm.public.MetricSubmission.include('streamer').where({ id: item.id }).first();
  }))!;
}

export async function applyConfiguredStreamerRole(member: GuildMember, level: StreamerLevel, displayName: string) {
  const config = await orm.GuildConfig.where({ guildId: member.guild.id }).first();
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
