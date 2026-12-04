import {SeedGate} from '@/components/session';
import Intake from '@/seed/ui/platform';
export default async function Platform({searchParams}:{searchParams:Promise<{season?:string}>}){const {season}=await searchParams;return <SeedGate key={season||'current'} season={season}><Intake/></SeedGate>;}
