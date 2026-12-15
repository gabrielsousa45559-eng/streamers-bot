import { AuditLogEvent, Client, Events } from 'discord.js';
import { dbPayload, dbResult, supabase } from '../db';
import { embed } from '../lib/ui';

export function registerLogging(client: Client) {
  client.on(Events.GuildMemberAdd, async member => {
    const card = embed('📥 NOVO MEMBRO', `**Conta:** ${member.user.tag} (<@${member.id}>)\n**ID Discord:** \`${member.id}\`\n**Conta criada:** <t:${Math.floor(member.user.createdTimestamp / 1000)}:F> (<t:${Math.floor(member.user.createdTimestamp / 1000)}:R>)\n**Entrou no servidor:** <t:${Math.floor(Date.now() / 1000)}:F>`);
    await write(member.guild.id, 'member.join', null, member.id, { username: member.user.tag, createdAt: member.user.createdAt.toISOString() });
    await send(member.guild.id, 'joinLogChannelId', card);
  });
  client.on(Events.GuildMemberRemove, async member => {
    const joined = member.joinedAt ? Math.floor(member.joinedAt.getTime() / 1000) : null;
    const accountAge = Math.floor(member.user.createdTimestamp / 1000);
    const card = embed('📤 MEMBRO SAIU DO SERVIDOR', `**Membro:** ${member.user.tag} (<@${member.id}>)\n**ID Discord:** \`${member.id}\`\n**Tempo no servidor:** ${joined ? `<t:${joined}:R> (desde <t:${joined}:F>)` : 'Não disponível'}\n**Conta criada:** <t:${accountAge}:F> (<t:${accountAge}:R>)\n**Cargos ao sair:** ${member.roles.cache.filter(role => role.id !== member.guild.id).map(role => `<@&${role.id}>`).join(', ') || 'Nenhum cargo visível'}\n**Saída registrada:** <t:${Math.floor(Date.now() / 1000)}:F>`);
    await write(member.guild.id, 'member.leave', null, member.id, { username: member.user.tag, joinedAt: member.joinedAt?.toISOString() ?? null, roleIds: member.roles.cache.filter(role => role.id !== member.guild.id).map(role => role.id) });
    await send(member.guild.id, 'leaveLogChannelId', card);
  });
  client.on(Events.GuildMemberUpdate, async (oldMember, newMember) => {
    const added = newMember.roles.cache.filter(role => !oldMember.roles.cache.has(role.id)); const removed = oldMember.roles.cache.filter(role => !newMember.roles.cache.has(role.id));
    if (added.size || removed.size) {
      const descriptions = [added.size ? `**Adicionados:** ${[...added.values()].map(role => `<@&${role.id}>`).join(', ')}` : '', removed.size ? `**Removidos:** ${[...removed.values()].map(role => `<@&${role.id}>`).join(', ')}` : ''].filter(Boolean).join('\n');
      await write(newMember.guild.id, 'member.roles.updated', newMember.id, newMember.id, { added: [...added.keys()], removed: [...removed.keys()] });
      await send(newMember.guild.id, 'botLogChannelId', embed('🛡️ CARGOS ATUALIZADOS', `**Membro:** <@${newMember.id}>\n${descriptions}\n**Alteração registrada:** <t:${Math.floor(Date.now() / 1000)}:F>`));
    }
  });
  client.on(Events.GuildMemberUpdate, async (oldMember, newMember) => {
    if (oldMember.premiumSinceTimestamp !== newMember.premiumSinceTimestamp && newMember.premiumSinceTimestamp) await send(newMember.guild.id, 'boostLogChannelId', embed('🚀 BOOST DO SERVIDOR', `<@${newMember.id}> impulsionou o servidor.`));
  });
  client.on(Events.MessageDelete, async message => {
    if (!message.guild || message.author?.bot) return;
    const content = message.content?.slice(0, 1500) || '_Sem conteúdo de texto_';
    await send(message.guild.id, 'messageLogChannelId', embed('🗑️ MENSAGEM APAGADA', `Autor: ${message.author ? `<@${message.author.id}>` : 'Desconhecido'}\nCanal: <#${message.channelId}>\n\n${content}`));
  });
  client.on(Events.MessageUpdate, async (before, after) => {
    if (!after.guild || after.author?.bot || before.content === after.content) return;
    await send(after.guild.id, 'messageLogChannelId', embed('✏️ MENSAGEM EDITADA', `Autor: <@${after.author.id}>\nCanal: <#${after.channelId}>\n[Ver mensagem](${after.url})\n\n**Antes:** ${(before.content || '').slice(0, 700)}\n**Depois:** ${(after.content || '').slice(0, 700)}`));
  });
}

async function write(guildId: string, action: string, actorId: string | null, subjectId?: string, details?: object) {
  await dbResult(supabase.from('audit_logs').insert(dbPayload({ guildId, action, actorId, subjectId, details })));
  await send(guildId, 'botLogChannelId', embed('📋 AÇÃO DO BOT', `${action}${subjectId ? ` • <@${subjectId}>` : ''}`));
}
async function send(guildId: string, setting: string, message: ReturnType<typeof embed>) {
  const record = await dbResult<any>(supabase.from('guild_configs').select('values').eq('guild_id', guildId).maybeSingle());
  const config = record?.values as Record<string, unknown> | undefined;
  const id = config?.[setting]; if (typeof id !== 'string') return;
  const { client } = await import('../bot/client'); const channel = await client.channels.fetch(id).catch(() => null);
  if (channel?.isTextBased() && !channel.isDMBased()) await channel.send({ embeds: [message], allowedMentions: { parse: [] } }).catch(() => undefined);
}
