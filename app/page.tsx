import { requireChatGPTUser } from './chatgpt-auth';
import WorkspaceApp from './workspace';
export const dynamic = 'force-dynamic';
export default async function Home() { const user = await requireChatGPTUser('/'); return <WorkspaceApp displayName={user.displayName}/>; }
