import type { RecordItem } from './models';

// Group the display only. Application IDs remain the target of every edit.
export function companyKey(name: string): string {
  return 'company:' + name.normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('ja');
}

export type CompanyGroup<T> = { key: string; name: string; items: T[] };

export function groupByCompany<T>(items: T[], companyFor: (item: T) => RecordItem<'company'> | undefined, missingId: (item: T) => string | null): CompanyGroup<T>[] {
  const groups = new Map<string, CompanyGroup<T>>();
  for (const item of items) {
    const company = companyFor(item);
    const key = company ? companyKey(company.data.name) : 'missing:' + (missingId(item) || 'unassigned');
    let group = groups.get(key);
    if (!group) {
      group = { key, name: company?.data.name.trim() || '企業未設定', items: [] };
      groups.set(key, group);
    }
    group.items.push(item);
  }
  return [...groups.values()];
}

export function groupApplications(items: RecordItem<'company'>[]) {
  return groupByCompany(items, item => item, item => item.id);
}
