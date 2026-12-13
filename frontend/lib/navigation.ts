import {
  Activity, Archive, Bell, BookOpen, CalendarClock, ChartNoAxesCombined, ChevronRight, CircleHelp,
  Clock, File, FileText, GitBranch, History, Inbox, LayoutDashboard, ListChecks, Mail, PanelTop,
  Plus, Send, Settings, Shield, Sparkles, Target, UserRound, Users, Workflow,
} from "lucide-react";

export const workspaceAreas = [
  { id: "email", name: "Everyday email", slug: "email", icon: Inbox, links: [
    { slug: "email", title: "Email home", icon: LayoutDashboard }, { slug: "inbox", title: "Inbox", icon: Inbox },
    { slug: "compose", title: "Compose", icon: Plus }, { slug: "sent", title: "Sent", icon: Send },
    { slug: "drafts", title: "Drafts", icon: File }, { slug: "scheduled", title: "Scheduled", icon: Clock },
    { slug: "assistant", title: "AI Assistant", icon: Sparkles },
    { slug: "analytics/email", title: "Email Analytics", icon: ChartNoAxesCombined },
    { slug: "analytics/productivity", title: "Productivity Reports", icon: PanelTop },
  ] },
  { id: "outreach", name: "Recruiter outreach", slug: "outreach", icon: Target, links: [
    { slug: "", title: "Overview", icon: LayoutDashboard },
    { slug: "outreach", title: "Outreach Dashboard", icon: Target },
    { slug: "campaigns", title: "Campaigns", icon: Mail },
    { slug: "campaigns/create", title: "Create Campaign", icon: Plus },
    { slug: "contacts", title: "HR Contacts", icon: Users },
    { slug: "templates", title: "Email Templates", icon: FileText },
    { slug: "resumes", title: "Resume Library", icon: BookOpen },
    { slug: "applications", title: "Application Tracker", icon: ListChecks },
    { slug: "followups", title: "Follow-up Manager", icon: CalendarClock },
    { slug: "analytics/campaigns", title: "Campaign Analytics", icon: Activity },
  ] },
] as const;

export const sharedNavigation = [
  { name: "Automation", links: [
    { slug: "workflows", title: "Workflow Builder", icon: Workflow },
    { slug: "rules", title: "Automation Rules", icon: GitBranch },
    { slug: "history", title: "Execution History", icon: History },
  ] },
  { name: "Settings", links: [
    { slug: "settings/accounts", title: "Connected Accounts", icon: Inbox },
    { slug: "settings/ai", title: "AI Configuration", icon: Sparkles },
    { slug: "settings/sending", title: "Sending Preferences", icon: Settings },
    { slug: "settings/profile", title: "Profile Settings", icon: UserRound },
    { slug: "settings/security", title: "Security", icon: Shield },
  ] },
];

export const extraLinks = [
  { slug: "contacts/import", title: "Import Contacts", icon: Archive },
  { slug: "notifications", title: "Notifications", icon: Bell },
  { slug: "onboarding", title: "Get Started", icon: CircleHelp },
];

export const destinations = [...workspaceAreas.flatMap((area) => [...area.links]), ...sharedNavigation.flatMap((group) => group.links), ...extraLinks];

export function areaFor(slug: string) {
  return workspaceAreas.find((area) => area.links.some((link) =>
    slug === link.slug || (link.slug !== "" && slug.startsWith(link.slug + "/"))))
    ?? (slug.startsWith("messages/") ? workspaceAreas[0] : undefined);
}

export function workspacePath(slug: string) {
  return slug ? "/workspace/" + slug : "/workspace";
}

export function titleFor(slug: string) {
  return destinations.find((item) => item.slug === slug)?.title ?? (
    slug.startsWith("campaigns/") ? "Campaign Details" :
    slug.startsWith("contacts/") ? "Contact Details" :
    slug.startsWith("applications/") ? "Application Details" :
    slug.startsWith("messages/") ? "Message Details" : "Workspace"
  );
}
