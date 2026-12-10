import { notFound } from "next/navigation";
import { AuthForm } from "@/components/auth-form";

const paths = ["login", "register", "forgot-password", "reset-password"];

export default async function AuthPage({ params }: { params: Promise<{ auth: string }> }) {
  const { auth } = await params;
  if (!paths.includes(auth)) notFound();
  return <AuthForm mode={auth} />;
}
