import { AttachmentBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder } from 'discord.js';
import { brand } from '../config';

export function embed(title: string, description: string) {
  return new EmbedBuilder().setColor(brand.color).setAuthor({ name: brand.name }).setTitle(title)
    .setDescription(description).setFooter({ text: 'ESTÚDIO STREAMER • DISTRITO RP' }).setTimestamp();
}
export const button = (id: string, label: string, style = ButtonStyle.Secondary, emoji?: string) => {
  const value = new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style);
  if (emoji) value.setEmoji(emoji);
  return value;
};
export const linkButton = (url: string, label: string, emoji?: string) => {
  const value = new ButtonBuilder().setURL(url).setLabel(label).setStyle(ButtonStyle.Link);
  if (emoji) value.setEmoji(emoji);
  return value;
};
export const row = (...items: ButtonBuilder[]) => new ActionRowBuilder<ButtonBuilder>().addComponents(...items);
export function imageFile(path: string, name = 'painel.gif') {
  return new AttachmentBuilder(path, { name });
}
export function validHttpUrl(raw: string): string | null {
  try { const url = new URL(raw); return ['http:', 'https:'].includes(url.protocol) ? url.toString() : null; }
  catch { return null; }
}
