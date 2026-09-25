import { sqliteTable, text, integer, index, check } from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';
export const mailSyncAccounts=sqliteTable('mail_sync_accounts',{
  ownerId:text('owner_id').primaryKey(),mailboxId:text('mailbox_id').notNull(),mailboxEmail:text('mailbox_email').notNull(),enabled:integer('enabled').notNull().default(1),lastChecked:text('last_checked'),
});
export const mailImports=sqliteTable('mail_imports',{
  id:text('id').primaryKey(),ownerId:text('owner_id').notNull(),mailboxId:text('mailbox_id').notNull(),eventKey:text('event_key').notNull(),eventId:text('event_id'),companyId:text('company_id'),companyKey:text('company_key').notNull(),payload:text('payload').notNull(),state:text('state').notNull(),appliedVersion:integer('applied_version').notNull(),updatedAt:text('updated_at').notNull(),
},t=>[index('idx_mail_imports_owner').on(t.ownerId,t.mailboxId)]);
export const mailAliases=sqliteTable('mail_aliases',{id:text('id').primaryKey(),ownerId:text('owner_id').notNull(),importId:text('import_id').notNull()});
// Keep only an identity marker so a delayed creation retry cannot restore removed data.
export const deletedCompanies = sqliteTable('deleted_companies', {
  id:text('id').primaryKey(), ownerId:text('owner_id').notNull(), version:integer('version').notNull(), deletedAt:text('deleted_at').notNull(),
});
export const records = sqliteTable('records', {
  id:text('id').primaryKey(), ownerId:text('owner_id').notNull(), kind:text('kind').notNull(), companyId:text('company_id'), payload:text('payload').notNull(), version:integer('version').notNull().default(1), createdAt:text('created_at').notNull(), updatedAt:text('updated_at').notNull(), deletedAt:text('deleted_at'),
},t=>[
  index('idx_records_owner_kind').on(t.ownerId,t.kind),
  index('idx_records_owner_company').on(t.ownerId,t.companyId),
  check('records_kind',sql`${t.kind} IN ('company','event','es')`),
  check('records_parent',sql`(${t.kind} = 'company' AND ${t.companyId} IS NULL) OR (${t.kind} IN ('event','es') AND ${t.companyId} IS NOT NULL)`),
]);
