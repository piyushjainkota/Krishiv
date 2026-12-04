import {SeedGate} from '@/components/session';
import Processing from '@/seed/ui/processing';
export default async function ProcessingPage({searchParams}:{searchParams:Promise<{season?:string}>}){const {season}=await searchParams;return <SeedGate key={season||'current'} season={season}><Processing/></SeedGate>;}
