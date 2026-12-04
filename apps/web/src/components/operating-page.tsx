'use client';
import {useEffect,useState,type ReactNode} from 'react';
import {PortalHeader} from '@/seed/ui/components/portal-chrome';
import {portalFetch,SessionError} from './session';
export function OperatingPage({module,children}:{module:'dispatch'|'handoff'|'settings';children:ReactNode}){const [user,setUser]=useState<any>(null),[error,setError]=useState<any>(null);useEffect(()=>{let active=true;portalFetch('/api/integration/identity').then(r=>{if(active)setUser(r.user)}).catch(e=>{if(active)setError(e)});return()=>{active=false};},[]);if(error)return <SessionError error={error}/>;if(!user)return <p role="status" className="bridgeLoading">Opening Krishiv workspace…</p>;return <div className="appShell bridgeStandalone"><PortalHeader activeModule={module} userName={user.name} userRole={user.role}/>{children}</div>;}
