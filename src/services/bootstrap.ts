import { Prisma } from '@prisma/client';
import { env } from '../config';
import { prisma } from '../db';

/** Importa os IDs do .env uma única vez; depois, o /config passa a ser a fonte de alterações. */
export async function seedInitialConfig() {
  const existing = await prisma.guildConfig.findUnique({ where: { guildId: env.DISCORD_GUILD_ID } });

  const envValue = (name: string) => {
    const value = process.env[name]?.trim();
    return value && !value.includes('[INSERIR_ID_AQUI') ? value : undefined;
  };
  const values: Record<string, unknown> = {};
  const settingMap: Record<string, string> = {
    formReviewChannelId: 'CHANNEL_FORM_REVIEW_ID', liveAnnouncementsChannelId: 'CHANNEL_LIVE_ANNOUNCEMENTS_ID',
    absencePanelChannelId: 'CHANNEL_ABSENCE_PANEL_ID', metricReviewChannelId: 'CHANNEL_METRICS_REVIEW_ID',
    metricApprovedChannelId: 'CHANNEL_METRICS_APPROVED_ID', requestReviewChannelId: 'CHANNEL_REQUEST_REVIEW_ID',
    ticketCategoryId: 'CATEGORY_TICKETS_ID', ticketLogChannelId: 'CHANNEL_TICKETS_LOG_ID',
    botLogChannelId: 'CHANNEL_BOT_LOG_ID', joinLogChannelId: 'CHANNEL_MEMBER_JOIN_LOG_ID',
    leaveLogChannelId: 'CHANNEL_MEMBER_LEAVE_LOG_ID', boostLogChannelId: 'CHANNEL_BOOST_LOG_ID',
    messageLogChannelId: 'CHANNEL_MESSAGE_LOG_ID', metricLogChannelId: 'CHANNEL_METRICS_LOG_ID',
    awardsChannelId: 'CHANNEL_AWARDS_ID',
    reviewerRoleId: 'ROLE_REVIEWER_ID', streamerLevel1RoleId: 'ROLE_STREAMER_LEVEL_1_ID',
    streamerLevel2RoleId: 'ROLE_STREAMER_LEVEL_2_ID', streamerLevel3RoleId: 'ROLE_STREAMER_LEVEL_3_ID',
    streamerLevel4RoleId: 'ROLE_STREAMER_LEVEL_4_ID', camRoleId: 'ROLE_CAM_ID', dvRoleId: 'ROLE_DV_ID',
    bonusRoleId: 'ROLE_BONUS_ID', absentRoleId: 'ROLE_ABSENT_ID', monthlyAwardRoleId: 'ROLE_MONTHLY_AWARD_ID',
  };
  for (const [key, envName] of Object.entries(settingMap)) {
    const value = envValue(envName);
    if (value) values[key] = value;
  }
  const panelEnv: Record<string, string> = {
    REQUIREMENTS: 'CHANNEL_REQUIREMENTS_PANEL_ID', BENEFITS: 'CHANNEL_BENEFITS_PANEL_ID',
    RULES: 'CHANNEL_RULES_PANEL_ID', VOUCHER_RULES: 'CHANNEL_VOUCHER_RULES_PANEL_ID',
    APPLICATION: 'CHANNEL_FORM_PANEL_ID', LIVE: 'CHANNEL_LIVE_PANEL_ID', METRICS: 'CHANNEL_METRICS_PANEL_ID',
    ABSENCE: 'CHANNEL_ABSENCE_PANEL_ID', CAM_REQUEST: 'CHANNEL_CAM_PANEL_ID',
    DV_REQUEST: 'CHANNEL_DV_PANEL_ID', BONUS_REQUEST: 'CHANNEL_BONUS_PANEL_ID',
    TICKETS: 'CHANNEL_TICKET_PANEL_ID', RANKING: 'CHANNEL_RANKING_PANEL_ID',
  };
  const panelChannels: Record<string, string> = {};
  for (const [kind, envName] of Object.entries(panelEnv)) {
    const value = envValue(envName);
    if (value) panelChannels[kind] = value;
  }
  const currentValues = (existing?.values ?? {}) as Record<string, unknown>;
  const currentPanels = (currentValues.panelChannels ?? {}) as Record<string, string>;
  values.panelChannels = { ...panelChannels, ...currentPanels };
  for (const [key, value] of Object.entries(values)) {
    if (key !== 'panelChannels' && currentValues[key] !== undefined) values[key] = currentValues[key];
  }
  const hours = (name: string, fallback: number) => {
    const value = Number(process.env[name]);
    return Number.isFinite(value) && value >= 0 ? Math.round(value * 60) : fallback * 60;
  };
  await prisma.guildConfig.upsert({ where: { guildId: env.DISCORD_GUILD_ID }, create: {
    guildId: env.DISCORD_GUILD_ID, values: values as Prisma.InputJsonObject,
    weeklyGoalMinutes: hours('WEEKLY_GOAL_HOURS', 18),
    monthlyGoalMinutes: hours('MONTHLY_GOAL_HOURS', 72),
    monthlyPrizeMinimumMinutes: hours('MONTHLY_PRIZE_MINIMUM_HOURS', 72),
  }, update: { values: values as Prisma.InputJsonObject } });
  console.log(`Configuração inicial importada do .env para o servidor ${env.DISCORD_GUILD_ID}.`);
}
