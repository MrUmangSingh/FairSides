/** The coach chat's settings. Server only: the key must never reach the browser. */
export interface CoachConfig {
  baseURL: string;
  apiKey: string;
  /** The name given to the model's deployment on Azure, not the model's own name. */
  deployment: string;
  supabaseUrl: string;
  supabaseKey: string;
}

/** Accepts the endpoint however Azure's pages show it, with or without a path on the end. */
export function azureBase(endpoint: string): string | null {
  try {
    const url = new URL(endpoint.trim());
    return url.protocol === "https:" ? `${url.origin}/openai/v1/` : null;
  } catch {
    return null;
  }
}

/** Null when anything is missing, and then the chat isn't offered at all. */
export function coachConfig(env: Record<string, string | undefined> = process.env): CoachConfig | null {
  const baseURL = azureBase(env.AZURE_OPENAI_ENDPOINT ?? "");
  const apiKey = env.AZURE_OPENAI_API_KEY?.trim();
  const deployment = env.AZURE_OPENAI_DEPLOYMENT?.trim();
  const supabaseUrl = env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseKey = env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!baseURL || !apiKey || !deployment || !supabaseUrl || !supabaseKey || env.NEXT_PUBLIC_FAIRSIDES_LOCAL === "1") return null;
  return { baseURL, apiKey, deployment, supabaseUrl, supabaseKey };
}
