"use client";
import {seedHref} from "../season";
import {unifiedSignOut} from "../unified-session";
import {SeasonToolbar} from "@/components/session";

import { useEffect, useState, type ReactNode } from "react";

type IconName = "menu" | "search" | "dashboard" | "masterData" | "intakeOps" | "stockLots" | "financeOps" | "reporting" | "administration" | "processing" | "chevron" | "leaf";

const iconPaths: Record<IconName, ReactNode> = {
  menu: <path d="M4 6h16M4 12h16M4 18h16" />,
  search: <><circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 4.5 4.5" /></>,
  dashboard: <><path d="M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z" /></>,
  masterData: <><path d="M6 3h12v18H6zM9 7h6M9 11h6M9 15h3M3 6v12M21 6v12" /></>,
  intakeOps: <><path d="M3 10 12 4l9 6v11H3zM8 21v-7h8v7M12 1v8m-3-3 3 3 3-3" /></>,
  stockLots: <><path d="m3 7 9-5 9 5v10l-9 5-9-5zM3 7l9 5 9-5M12 12v10M7 4.8l10 5.5" /></>,
  financeOps: <><path d="M3 5h18v14H3zM3 9h18M6 15h4M15 14h3" /></>,
  reporting: <><path d="M4 3v18h17M8 17v-5M13 17V8M18 17V4" /></>,
  administration: <><circle cx="12" cy="8" r="4" /><path d="M4 21v-2a8 8 0 0 1 16 0v2M18 3l2-1 2 2-1 2" /></>,
  processing: <><path d="M3 21V9l6 4V9l6 4V3h4v18zM7 17h1M11 17h1M16 17h1" /></>,
  chevron: <path d="m9 5 7 7-7 7" />,
  leaf: <><path d="M20 3c0 12-4 17-11 16C1 18 4 7 20 3Z M4 21 15 10" /></>
};

export function PortalIcon({ name, className = "" }: { name: string; className?: string }) {
  const iconName = name in iconPaths ? name as IconName : "masterData";
  return <svg className={`portalIcon ${className}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{iconPaths[iconName]}</svg>;
}

export function usePortalSidebar() {
  const [sidebarOpen, setSidebarOpen] = useState(true);
  useEffect(() => {
    const media = window.matchMedia("(max-width: 900px)");
    const update = () => setSidebarOpen(!media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  useEffect(() => {
    if (!sidebarOpen) return;
    function handleEscape(event: KeyboardEvent) {
      if (event.key !== "Escape" || !window.matchMedia("(max-width: 900px)").matches) return;
      setSidebarOpen(false);
      document.querySelector<HTMLButtonElement>(".portalMenuToggle")?.focus();
    }
    window.addEventListener("keydown", handleEscape);
    return () => window.removeEventListener("keydown", handleEscape);
  }, [sidebarOpen]);
  function closeMobileSidebar() {
    if (window.matchMedia("(max-width: 900px)").matches) {
      setSidebarOpen(false);
      document.getElementById("workspace-content")?.focus();
    }
  }
  return { sidebarOpen, setSidebarOpen, closeMobileSidebar };
}

export function PortalHeader({ activeModule, sidebarOpen = false, onToggleSidebar, userName, userRole, onLogout }: {
  activeModule: "intake" | "processing" | "dispatch" | "handoff" | "settings";
  sidebarOpen?: boolean;
  onToggleSidebar?: () => void;
  userName?: string;
  userRole?: string;
  onLogout?: () => void;
}) {
  return <>
    <a className="portalSkipLink" href="#workspace-content">Skip to main content</a>
    <header className="topBar portalTopBar">
      <a className="portalWordmark" href="/">KRISHIV <span>SEEDS</span></a>
      {onToggleSidebar ? <button className="portalMenuToggle" type="button" onClick={onToggleSidebar} aria-label="Toggle navigation" aria-controls="workspace-sidebar" aria-expanded={sidebarOpen}><PortalIcon name="menu" /></button> : null}
      <nav className="portalModuleNav" aria-label="Workspace modules">
        <a className={activeModule === "intake" ? "active" : ""} href={seedHref('intake')} aria-current={activeModule === "intake" ? "page" : undefined}>Raw Seed Intake</a>
        <a className={activeModule === "processing" ? "active" : ""} href={seedHref('processing')} aria-current={activeModule === "processing" ? "page" : undefined}>Processing</a>
        <a className={activeModule === "dispatch" ? "active" : ""} href="/dispatch" aria-current={activeModule === "dispatch" ? "page" : undefined}>Warehouse & dispatch</a>
        <a className={activeModule === "handoff" ? "active" : ""} href="/lot-transfers" aria-current={activeModule === "handoff" ? "page" : undefined}>Lot transfers</a>
      </nav>
      <details className="portalAccount">
        <summary><img src="/krishiv-logo.svg" alt="" /><span>KRISHIV AGRI GENETICS LLP</span><PortalIcon name="chevron" /></summary>
        <div className="portalAccountPanel">
          <strong>{userName || "KRISHIV Seeds"}</strong>
          <span>{userRole || (activeModule === "processing" ? "Processing workspace" : "Agency workspace")}</span>
          <a href={seedHref('intake')}>Raw seed intake</a>
          <a href={seedHref('processing')}>Processing</a>
          <a href="/dispatch">Warehouse & dispatch</a>
          <a href="/lot-transfers">Lot transfers</a>
          <a href="/account">My account</a>
          {userRole==='ADMIN'?<a href="/users">User logins</a>:null}
          {userRole==='ADMIN'?<a href="/settings">Integration settings</a>:null}
          <button type="button" onClick={()=>{if(onLogout)onLogout();else void unifiedSignOut();}}>Sign out</button>
        </div>
      </details>
    </header>
  </>;
}

export function PortalAnnouncement({ seasonLabel, moduleLabel }: { seasonLabel: string; moduleLabel: string }) {
  return <><div className="portalAnnouncement"><span>Announcement</span><p>{seasonLabel} <span aria-hidden="true">·</span> {moduleLabel}</p></div><SeasonToolbar/></>;
}

export function PortalSidebar({ children, search, onSearch, online = true }: { children: ReactNode; search: string; onSearch: (value: string) => void; online?: boolean }) {
  return <aside className="sidebar portalSidebar" id="workspace-sidebar" aria-label="Main navigation">
    <div className="sidebarBrand">
      <img className="sidebarLogo" src="/krishiv-logo.svg" alt="Krishiv Seeds" />
      <div><strong>KRISHIV AGRI<br />GENETICS LLP</strong><span className="portalOnline"><i />{online ? "Online" : "Workspace"}</span></div>
    </div>
    <label className="portalSidebarSearch"><span className="portalVisuallyHidden">Search navigation</span><input type="search" placeholder="Search..." value={search} onChange={(event) => onSearch(event.target.value)} /><PortalIcon name="search" /></label>
    {children}
  </aside>;
}

export function PortalSeasonContext({ year, season, children }: { year: string; season: string; children?: ReactNode }) {
  return <div className="portalSeasonContext" aria-label="Current workspace season">
    <label><span>Year</span><input aria-label="Workspace year" readOnly value={year} /></label>
    <label><span>Season</span><input aria-label="Workspace season" readOnly value={season} /></label>
    {children}
  </div>;
}
