import { getAccessUser } from './access-auth';
import WorkspaceApp from './workspace';
export const dynamic = 'force-dynamic';
export default async function Home() { const user = await getAccessUser(); if (!user) return <main style={{padding:24}}>ログインが必要です。ページを再読み込みしてください。</main>; return <WorkspaceApp displayName={user.displayName}/>; }
