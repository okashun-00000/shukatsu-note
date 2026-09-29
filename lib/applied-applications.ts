import { isInternship, type Company, type RecordItem } from './models';

const submittedStages: ReadonlySet<Company['stage']> = new Set(['応募済み','ES提出','書類選考','一次面接','二次面接','最終面接','内定','お見送り','辞退']);

export function applicationEvidence(company: RecordItem<'company'>, submittedEsCompanyIds: ReadonlySet<string>): string | null {
  if (submittedStages.has(company.data.stage)) return '選考状況：' + company.data.stage;
  if (submittedEsCompanyIds.has(company.id)) return '提出済みESあり';
  if (isInternship(company.data.applicationType)) {
    if (['結果待ち','合格','不合格'].includes(company.data.internship.selection)) return 'インターン選考：' + company.data.internship.selection;
    if (['参加予定','参加済み'].includes(company.data.internship.participation)) return 'インターン：' + company.data.internship.participation;
  }
  return null;
}
