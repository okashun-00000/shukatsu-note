import { sqliteTable, text, integer, index, check } from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';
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
