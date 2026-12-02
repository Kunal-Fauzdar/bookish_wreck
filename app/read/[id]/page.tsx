"use client";

import { useParams, useRouter } from "next/navigation";
import { useEffect } from "react";
import Loading from "@/components/Loading";
import Reader from "@/components/Reader";
import { useSession } from "@/lib/useSession";

export default function ReadPage() {
  const { id } = useParams<{ id: string }>();
  const session = useSession();
  const router = useRouter();

  useEffect(() => {
    if (session === null) router.replace("/");
  }, [session, router]);

  if (!session) return <Loading message="Unlocking the doors…" />;
  return <Reader key={id} bookId={id} />;
}
