#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/6d5e3fe4d962c785547e1ee04fe8cab02ef5323ce4dc2839cf6edc59e85ab90a/contract';
import endContract from '../../snapshots/6d5e3fe4d962c785547e1ee04fe8cab02ef5323ce4dc2839cf6edc59e85ab90a/contract.json' with { type: 'json' };
import {
  Migration,
  MigrationCLI,
  col,
  fn,
  lit,
  primaryKey,
  sql,
} from '@prisma/orm-postgres/migration';

export default class M extends Migration<never, End> {
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.createSchema({ schema: 'public' }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'AbsenceStatus',
        members: ['ACTIVE', 'ENDED'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'ApplicationStatus',
        members: ['IN_PROGRESS', 'PENDING', 'APPROVED', 'REJECTED'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'MetricStatus',
        members: ['PENDING', 'APPROVED', 'REJECTED'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'PanelKind',
        members: [
          'REQUIREMENTS',
          'BENEFITS',
          'RULES',
          'VOUCHER_RULES',
          'APPLICATION',
          'LIVE',
          'METRICS',
          'ABSENCE',
          'CAM_REQUEST',
          'DV_REQUEST',
          'BONUS_REQUEST',
          'TICKETS',
          'RANKING',
        ],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'RequestType',
        members: ['DV', 'CAM', 'BONUS'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'ReviewStatus',
        members: ['PENDING', 'APPROVED', 'REJECTED'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'StreamerLevel',
        members: ['LEVEL_1', 'LEVEL_2', 'LEVEL_3', 'LEVEL_4'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'TicketStatus',
        members: ['OPEN', 'CLOSED'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'TicketType',
        members: ['SUPPORT', 'QUESTIONS'],
      }),
      this.createTable({
        schema: 'public',
        table: 'Absence',
        columns: [
          col('createdAt', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('endedAt', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('expectedReturn', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('reason', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('status', '"AbsenceStatus"', {
            notNull: true,
            default: lit('ACTIVE'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'AbsenceStatus' } },
          }),
          col('streamerId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'Application',
        columns: [
          col('answers', 'jsonb', { notNull: true, codecRef: { codecId: 'pg/jsonb@1' } }),
          col('applicantId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('createdAt', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('guildId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('profileImageUrl', 'character varying(2048)', {
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 2048 } },
          }),
          col('reviewChannelId', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('reviewMessageId', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('reviewReason', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('reviewedAt', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('reviewerId', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('status', '"ApplicationStatus"', {
            notNull: true,
            default: lit('IN_PROGRESS'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'ApplicationStatus' } },
          }),
          col('streamerId', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('submittedAt', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('updatedAt', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'AuditLog',
        columns: [
          col('action', 'character varying(80)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 80 } },
          }),
          col('actorId', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('createdAt', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('details', 'jsonb', { codecRef: { codecId: 'pg/jsonb@1' } }),
          col('guildId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('subjectId', 'text', { codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'GuildConfig',
        columns: [
          col('guildId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('monthlyGoalMinutes', 'int4', {
            notNull: true,
            default: lit(4320),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('monthlyPrizeMinimumMinutes', 'int4', {
            notNull: true,
            default: lit(4320),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('updatedAt', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('values', 'jsonb', { notNull: true, codecRef: { codecId: 'pg/jsonb@1' } }),
          col('weeklyGoalMinutes', 'int4', {
            notNull: true,
            default: lit(1080),
            codecRef: { codecId: 'pg/int4@1' },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'LiveSession',
        columns: [
          col('announcementChannelId', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('announcementMessageId', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('durationMinutes', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('endedAt', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('link', 'character varying(2048)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 2048 } },
          }),
          col('startedAt', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('streamerId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('title', 'character varying(256)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 256 } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'MetricSubmission',
        columns: [
          col('cityId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('displayName', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('durationMinutes', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('proofUrl', 'character varying(2048)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 2048 } },
          }),
          col('reviewMessageId', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('reviewReason', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('reviewedAt', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('reviewerId', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('status', '"MetricStatus"', {
            notNull: true,
            default: lit('PENDING'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'MetricStatus' } },
          }),
          col('streamerId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('submittedAt', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'PanelContent',
        columns: [
          col('body', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('channelId', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('guildId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('imageUrl', 'character varying(2048)', {
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 2048 } },
          }),
          col('kind', '"PanelKind"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'PanelKind' } },
          }),
          col('messageId', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('title', 'character varying(256)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 256 } },
          }),
          col('updatedAt', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'StaffRequest',
        columns: [
          col('createdAt', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('details', 'jsonb', { notNull: true, codecRef: { codecId: 'pg/jsonb@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('reviewMessageId', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('reviewReason', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('reviewedAt', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('reviewerId', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('status', '"ReviewStatus"', {
            notNull: true,
            default: lit('PENDING'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'ReviewStatus' } },
          }),
          col('streamerId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('type', '"RequestType"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'RequestType' } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'Streamer',
        columns: [
          col('active', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('approvedAt', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('cityId', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('createdAt', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('discordId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('displayName', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('guildId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('level', '"StreamerLevel"', {
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'StreamerLevel' } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'Ticket',
        columns: [
          col('channelId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('claimedById', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('closedAt', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('createdAt', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('guildId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('openerId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('status', '"TicketStatus"', {
            notNull: true,
            default: lit('OPEN'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'TicketStatus' } },
          }),
          col('transcriptUrl', 'character varying(2048)', {
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 2048 } },
          }),
          col('type', '"TicketType"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'TicketType' } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'Voucher',
        columns: [
          col('amount', 'numeric(10,2)', {
            notNull: true,
            codecRef: { codecId: 'pg/numeric@1', typeParams: { precision: 10, scale: 2 } },
          }),
          col('code', 'character varying(64)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 64 } },
          }),
          col('createdAt', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('cycle', 'character varying(7)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 7 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('streamerId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Absence',
        index: 'Absence_streamerId_status_idx',
        columns: ['streamerId', 'status'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Application',
        index: 'Application_guildId_applicantId_status_idx',
        columns: ['guildId', 'applicantId', 'status'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'AuditLog',
        index: 'AuditLog_guildId_createdAt_idx',
        columns: ['guildId', 'createdAt'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'GuildConfig',
        index: 'GuildConfig_guildId_key',
        columns: ['guildId'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'LiveSession',
        index: 'LiveSession_startedAt_idx',
        columns: ['startedAt'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'LiveSession',
        index: 'LiveSession_streamerId_endedAt_idx',
        columns: ['streamerId', 'endedAt'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'MetricSubmission',
        index: 'MetricSubmission_status_submittedAt_idx',
        columns: ['status', 'submittedAt'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'MetricSubmission',
        index: 'MetricSubmission_streamerId_status_submittedAt_idx',
        columns: ['streamerId', 'status', 'submittedAt'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'PanelContent',
        index: 'PanelContent_guildId_kind_key',
        columns: ['guildId', 'kind'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'StaffRequest',
        index: 'StaffRequest_status_createdAt_idx',
        columns: ['status', 'createdAt'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Streamer',
        index: 'Streamer_guildId_active_idx',
        columns: ['guildId', 'active'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Streamer',
        index: 'Streamer_guildId_discordId_key',
        columns: ['guildId', 'discordId'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'Ticket',
        index: 'Ticket_channelId_key',
        columns: ['channelId'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'Ticket',
        index: 'Ticket_guildId_openerId_status_idx',
        columns: ['guildId', 'openerId', 'status'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Voucher',
        index: 'Voucher_code_key',
        columns: ['code'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'Voucher',
        index: 'Voucher_cycle_createdAt_idx',
        columns: ['cycle', 'createdAt'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'Absence',
        foreignKey: {
          name: 'Absence_streamerId_fkey',
          columns: ['streamerId'],
          references: { schema: 'public', table: 'Streamer', columns: ['id'] },
          onDelete: 'restrict',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'Application',
        foreignKey: {
          name: 'Application_streamerId_fkey',
          columns: ['streamerId'],
          references: { schema: 'public', table: 'Streamer', columns: ['id'] },
          onDelete: 'setNull',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'LiveSession',
        foreignKey: {
          name: 'LiveSession_streamerId_fkey',
          columns: ['streamerId'],
          references: { schema: 'public', table: 'Streamer', columns: ['id'] },
          onDelete: 'restrict',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'MetricSubmission',
        foreignKey: {
          name: 'MetricSubmission_streamerId_fkey',
          columns: ['streamerId'],
          references: { schema: 'public', table: 'Streamer', columns: ['id'] },
          onDelete: 'restrict',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'StaffRequest',
        foreignKey: {
          name: 'StaffRequest_streamerId_fkey',
          columns: ['streamerId'],
          references: { schema: 'public', table: 'Streamer', columns: ['id'] },
          onDelete: 'restrict',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'Voucher',
        foreignKey: {
          name: 'Voucher_streamerId_fkey',
          columns: ['streamerId'],
          references: { schema: 'public', table: 'Streamer', columns: ['id'] },
          onDelete: 'restrict',
          onUpdate: 'cascade',
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
