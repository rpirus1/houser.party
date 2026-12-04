/**
 * Reads a JSON answer from the curation APIs. When the body is not JSON (Cloudflare's HTML error
 * page when a Worker is stopped, a proxy's page), the curator gets a sentence, not the parser's
 * `Unexpected token '<'`.
 */
export async function readJson<T>(res: Response): Promise<T> {
  try {
    return (await res.json()) as T;
  } catch {
    throw new Error(`The server could not finish (HTTP ${res.status}). Try again.`);
  }
}
