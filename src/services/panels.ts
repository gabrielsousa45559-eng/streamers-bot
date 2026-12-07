import { prisma } from '../db';
import type { PublicPanelKind } from '../panels/publish';
import { Prisma } from '@prisma/client';

export async function setConfig(guildId: string, key: string, value: unknown) {
  const current = await prisma.guildConfig.findUnique({ where: { guildId } });
  const values = { ...((current?.values ?? {}) as Record<string, unknown>), [key]: value } as Prisma.InputJsonObject;
  return prisma.guildConfig.upsert({ where: { guildId }, create: { guildId, values }, update: { values } });
}

export async function setPanelText(guildId: string, kind: PublicPanelKind, title: string, body: string) {
  return prisma.panelContent.upsert({ where: { guildId_kind: { guildId, kind } },
    create: { guildId, kind, title, body }, update: { title, body } });
}

export async function setGoals(guildId: string, weeklyHours: number, monthlyHours: number, prizeHours: number) {
  return prisma.guildConfig.upsert({ where: { guildId }, create: { guildId, values: {}, weeklyGoalMinutes: Math.round(weeklyHours * 60), monthlyGoalMinutes: Math.round(monthlyHours * 60), monthlyPrizeMinimumMinutes: Math.round(prizeHours * 60) }, update: { weeklyGoalMinutes: Math.round(weeklyHours * 60), monthlyGoalMinutes: Math.round(monthlyHours * 60), monthlyPrizeMinimumMinutes: Math.round(prizeHours * 60) } });
}
