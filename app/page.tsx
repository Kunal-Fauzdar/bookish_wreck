"use client";

import Colophon from "@/components/Colophon";
import ConfigNotice from "@/components/ConfigNotice";
import Library from "@/components/Library";
import Loading from "@/components/Loading";
import Masthead from "@/components/Masthead";
import SignIn from "@/components/SignIn";
import { isSupabaseConfigured } from "@/lib/supabase";
import { useSession } from "@/lib/useSession";

export default function Home() {
  const session = useSession();

  let body: React.ReactNode;
  if (!isSupabaseConfigured()) body = <ConfigNotice />;
  else if (session === undefined) body = <Loading message="Unlocking the doors…" />;
  else if (!session) body = <SignIn />;
  else body = <Library email={session.user.email ?? "Reader"} />;

  return (
    <div className="room">
      <Masthead />
      <main>{body}</main>
      <Colophon />
    </div>
  );
}
