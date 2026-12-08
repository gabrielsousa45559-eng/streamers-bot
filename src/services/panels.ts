import { and } from '@prisma/orm-postgres/orm-client';
import { orm } from '../db';
import type { PublicPanelKind } from '../panels/publish';

export async function setConfig(guildId: string, key: string, value: unknown) {
  const current = await orm.GuildConfig.where({ guildId }).first();
  const values = { ...((current?.values ?? {}) as Record<string, unknown>), [key]: value };
  if (current) return orm.GuildConfig.where({ id: current.id }).update({ values: values as never });
  return orm.GuildConfig.create({ guildId, values: values as never });
}

export async function setPanelText(guildId: string, kind: PublicPanelKind, title: string, body: string) {
  const saved = await orm.PanelContent.where((p) => and(p.guildId.eq(guildId), p.kind.eq(kind))).first();
  if (saved) return orm.PanelContent.where({ id: saved.id }).update({ title, body });
  return orm.PanelContent.create({ guildId, kind, title, body });
}

export async function setGoals(guildId: string, weeklyHours: number, monthlyHours: number, prizeHours: number) {
  const current = await orm.GuildConfig.where({ guildId }).first();
  const data = { weeklyGoalMinutes: Math.round(weeklyHours * 60), monthlyGoalMinutes: Math.round(monthlyHours * 60), monthlyPrizeMinimumMinutes: Math.round(prizeHours * 60) };
  if (current) return orm.GuildConfig.where({ id: current.id }).update(data);
  return orm.GuildConfig.create({ guildId, values: {}, ...data });
}
