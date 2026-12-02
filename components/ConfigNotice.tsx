export default function ConfigNotice() {
  return (
    <div className="parchment-card notice">
      <h2>The library is not yet chartered</h2>
      <p>
        Supabase credentials are missing. Copy <code>.env.example</code> to <code>.env.local</code>, fill in{" "}
        <code>NEXT_PUBLIC_SUPABASE_URL</code> and <code>NEXT_PUBLIC_SUPABASE_ANON_KEY</code>, run the SQL in{" "}
        <code>supabase/migrations</code>, then restart the server. On Vercel, add the same two variables under
        Project&nbsp;→&nbsp;Settings&nbsp;→&nbsp;Environment Variables.
      </p>
    </div>
  );
}
