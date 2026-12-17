import { GuildMember } from 'discord.js';
import { dbPayload, dbResult, supabase } from '../db';

export type StreamerLevel = 'LEVEL_1' | 'LEVEL_2' | 'LEVEL_3' | 'LEVEL_4';
export type CreatorType = 'STREAMER' | 'INFLUENCER';

export async function decideApplication(guildId: string, applicantId: string, reviewerId: string, approve: boolean, reason?: string, level?: StreamerLevel, creatorType: CreatorType = 'STREAMER') {
  const pending = await dbResult<any>(supabase.from('applications').select('*').eq('guild_id', guildId).eq('applicant_id', applicantId).eq('status', 'PENDING').order('submitted_at', { ascending: false }).limit(1).maybeSingle());
  if (!pending) throw new Error('Não há formulário pendente desta pessoa.');
  if (approve && creatorType === 'STREAMER' && !level) throw new Error('Escolha o nível do streamer antes de aprovar.');
  const updated = await dbResult<any>(supabase.from('applications').update(dbPayload({ status: approve ? 'APPROVED' : 'REJECTED', reviewerId, reviewReason: approve ? null : reason, reviewedAt: new Date() })).eq('id', pending.id).eq('status', 'PENDING').select('*').maybeSingle());
  if (!updated) throw new Error('Este formulário já foi analisado.');
  if (approve) {
    const answers = Array.isArray(pending.answers) ? pending.answers : [];
    const displayName = (answers.length >= 13 && typeof answers[6] === 'string' ? answers[6] : answers[0])?.slice(0, 80);
    const cityId = typeof answers[5] === 'string' ? answers[5].slice(0, 80) : undefined;
    await dbResult(supabase.from('streamers').upsert(dbPayload({ guildId, discordId: applicantId, displayName, cityId, creatorType, level: creatorType === 'STREAMER' ? level : null, active: true, approvedAt: new Date() }), { onConflict: 'guild_id,discord_id' }).select('*').single());
  }
  return updated;
}

export async function applyConfiguredInfluencerRole(member: GuildMember, displayName: string, cityId?: string) {
  const row = await dbResult<any>(supabase.from('guild_configs').select('values').eq('guild_id', member.guild.id).maybeSingle());
  const values = (row?.values ?? {}) as Record<string, unknown>;
  const generalRole = process.env.ROLE_STREAMER_GENERAL_ID?.trim() || (typeof values.generalStreamerRoleId === 'string' ? values.generalStreamerRoleId : '1578855413766557743');
  const influencerRole = process.env.ROLE_INFLUENCER_ID?.trim() || (typeof values.influencerRoleId === 'string' ? values.influencerRoleId : '');
  const tierRoles = ['streamerLevel1RoleId', 'streamerLevel2RoleId', 'streamerLevel3RoleId', 'streamerLevel4RoleId'].map(key => values[key]).filter((value): value is string => typeof value === 'string' && value.length > 0);
  const toRemove = tierRoles.filter(id => member.roles.cache.has(id));
  if (toRemove.length) await member.roles.remove(toRemove, 'Perfil aprovado na categoria Influencer');
  await member.roles.add(influencerRole ? [generalRole, influencerRole] : [generalRole], 'Formulário Influencer aprovado');
  const numericCityId = cityId?.trim() && /^\d+$/.test(cityId.trim()) ? cityId.trim() : '';
  await member.setNickname((numericCityId ? `${displayName} | ${numericCityId}` : displayName).slice(0, 32), 'Formulário Influencer aprovado');
}

export async function decideMetric(messageId: string, reviewerId: string, approve: boolean, reason?: string) {
  const pending = await dbResult<any>(supabase.from('metric_submissions').select('*,streamer:streamers(*)').eq('id', messageId).eq('status', 'PENDING').maybeSingle());
  if (!pending) throw new Error('Esta métrica já foi analisada ou não está disponível.');
  const updated = await dbResult<any>(supabase.from('metric_submissions').update(dbPayload({ status: approve ? 'APPROVED' : 'REJECTED', reviewerId, reviewReason: approve ? null : reason, reviewedAt: new Date() })).eq('id', messageId).eq('status', 'PENDING').select('*,streamer:streamers(*)').maybeSingle());
  if (!updated) throw new Error('Esta métrica já foi analisada.');
  return updated;
}

export async function applyConfiguredStreamerRole(member: GuildMember, level: StreamerLevel, displayName: string, cityId?: string) {
  const config = await dbResult<any>(supabase.from('guild_configs').select('*').eq('guild_id', member.guild.id).maybeSingle());
  const values = (config?.values ?? {}) as Record<string, unknown>;
  const roleKey: Record<StreamerLevel, string> = {
    LEVEL_1: 'streamerLevel1RoleId', LEVEL_2: 'streamerLevel2RoleId',
    LEVEL_3: 'streamerLevel3RoleId', LEVEL_4: 'streamerLevel4RoleId',
  };
  const chosen = values[roleKey[level]];
  if (typeof chosen !== 'string' || !chosen) throw new Error(`Configure o cargo ${level.replace('_', ' ')} em /config cargo antes de aprovar.`);
  const generalRoleId = process.env.ROLE_STREAMER_GENERAL_ID?.trim() || (typeof values.generalStreamerRoleId === 'string' ? values.generalStreamerRoleId : '1578855413766557743');
  const allRoleIds = ['streamerLevel1RoleId', 'streamerLevel2RoleId', 'streamerLevel3RoleId', 'streamerLevel4RoleId']
    .map(key => values[key]).filter((value): value is string => typeof value === 'string' && Boolean(value));
  const toRemove = allRoleIds.filter(id => id !== chosen && member.roles.cache.has(id));
  if (toRemove.length) await member.roles.remove(toRemove, 'Atualização do nível de streamer');
  await member.roles.add([chosen, generalRoleId], 'Formulário de streamer aprovado');
  const numericCityId = cityId?.trim() && /^\d+$/.test(cityId.trim()) ? cityId.trim() : '';
  const nickname = numericCityId ? `${displayName} | ${numericCityId}` : displayName;
  await member.setNickname(nickname.slice(0, 32), 'Formulário de streamer aprovado');
}
