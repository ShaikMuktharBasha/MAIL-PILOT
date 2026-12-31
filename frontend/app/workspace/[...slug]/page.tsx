import { notFound } from "next/navigation";
import { Dashboard } from "@/components/dashboard";
import { CampaignDetails, CampaignList, CreateCampaign } from "@/components/campaigns";
import { ContactsPage, ImportPage } from "@/components/contacts";
import { EmailHome } from "@/components/email-home";
import { ComposePage, MailList, MessagePage } from "@/components/mail";
import { ResumesPage, TemplatesPage } from "@/components/library";
import { AssistantPage } from "@/components/assistant";
import { ConnectedAccounts, NotificationsPage, Onboarding, PreferencePage, ProfilePage, SecurityPage } from "@/components/settings";
import { ApplicationsPage, FollowupsPage } from "@/components/applications";
import { AutomationPage } from "@/components/automation";
import { Reports } from "@/components/reports";

export default async function WorkspacePage({ params }: { params: Promise<{ slug: string[] }> }) {
  const { slug } = await params;
  const [root, child, nested] = slug;
  if (root === "campaigns" && child && child !== "create" && (!nested || nested === "preview") && slug.length <= 3) return <CampaignDetails key={child} id={child} />;
  if (slug.length === 2) {
    if (root === "contacts") return child === "import" ? <ImportPage /> : <ContactsPage id={child} />;
    if (root === "campaigns" && child === "create") return <CreateCampaign />;
    if (root === "applications") return <ApplicationsPage id={child} />;
    if (root === "messages") return <MessagePage id={child} />;
    if (root === "compose") return <ComposePage id={child} />;
    if (root === "analytics" && ["email", "campaigns", "productivity"].includes(child)) return <Reports key={child} kind={child} />;
    if (root === "settings") {
      if (child === "accounts") return <ConnectedAccounts />;
      if (child === "ai" || child === "sending") return <PreferencePage key={child} kind={child} />;
      if (child === "profile") return <ProfilePage />;
      if (child === "security") return <SecurityPage />;
    }
  }
  if (slug.length !== 1) notFound();
  switch (root) {
    case "email": return <EmailHome />;
    case "inbox": case "sent": case "drafts": case "scheduled":
      return <MailList key={root} initial={root === "drafts" ? "draft" : root} />;
    case "compose": return <ComposePage />;
    case "assistant": return <AssistantPage />;
    case "outreach": return <Dashboard title="Outreach Dashboard" />;
    case "campaigns": return <CampaignList />;
    case "contacts": return <ContactsPage />;
    case "templates": return <TemplatesPage />;
    case "resumes": return <ResumesPage />;
    case "applications": return <ApplicationsPage />;
    case "followups": return <FollowupsPage />;
    case "workflows": return <AutomationPage mode="builder" />;
    case "rules": return <AutomationPage mode="rules" />;
    case "history": return <AutomationPage mode="history" />;
    case "notifications": return <NotificationsPage />;
    case "onboarding": return <Onboarding />;
    default: notFound();
  }
}
